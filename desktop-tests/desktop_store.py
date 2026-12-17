"""Experimental SMB store: SQLite only on the local PC; immutable network snapshots."""
from pathlib import Path
import contextlib, hashlib, os, re, shutil, sqlite3, threading, time, uuid, datetime
if os.name == "nt":
    import msvcrt
else:
    import fcntl

class StoreError(RuntimeError): pass

def digest(path):
    with open(path,"rb") as f: return hashlib.file_digest(f,"sha256").hexdigest()

def verify_db(path):
    db=sqlite3.connect(path)
    try:
        if db.execute("PRAGMA quick_check").fetchall()!=[("ok",)]: raise StoreError("Uszkodzona migawka danych. Przerwano pracę.")
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='hall_state'").fetchone(): raise StoreError("Nieprawidłowa baza testowa.")
    finally: db.close()

class SharedStore:
    def __init__(self, shared, local, check_release=lambda:None):
        self.shared=Path(shared)
        self.local=Path(local)
        self.local.parent.mkdir(parents=True,exist_ok=True)
        self.shared.mkdir(exist_ok=True)
        self.snapshots=self.shared/"Migawki"
        self.snapshots.mkdir(exist_ok=True)
        self.backups=self.shared/"Kopie_dzienne"
        self.backups.mkdir(exist_ok=True)
        self.check_release=check_release
        self.mutex=threading.Lock()
        self.rev=None

    @contextlib.contextmanager
    def lock(self):
        with self.mutex:
            f=open(self.shared/"blokada.dat","a+b",buffering=0)
            acquired=False
            try:
                # The byte at offset zero remains a permanent rendezvous. Never delete
                # or replace the lock file during operation.
                if os.fstat(f.fileno()).st_size==0: f.write(b"0"); f.flush(); os.fsync(f.fileno())
                deadline=time.monotonic()+12
                while True:
                    try:
                        f.seek(0)
                        if os.name=="nt": msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1)
                        else: fcntl.flock(f.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
                        acquired=True
                        break
                    except OSError:
                        if time.monotonic()>=deadline: raise StoreError("Dysk zajęty lub niedostępny. Odśwież i spróbuj ponownie.")
                        time.sleep(.15)
                yield f
            finally:
                if acquired:
                    try:
                        f.seek(0)
                        if os.name=="nt": msvcrt.locking(f.fileno(),msvcrt.LK_UNLCK,1)
                        else: fcntl.flock(f.fileno(),fcntl.LOCK_UN)
                    except OSError: pass
                f.close()

    def latest(self):
        # Never choose a file ending .part or silently ignore a corrupted newest generation.
        files=[(int(p.stem),p) for p in self.snapshots.iterdir() if re.fullmatch(r"[0-9]{16}\.db",p.name)]
        return max(files,default=(0,None),key=lambda p:p[0])

    def pull(self,rev,path):
        if self.rev==rev and self.local.is_file(): return
        if not path: raise StoreError("Brak danych testowych. Nie utworzono pustej bazy w zastępstwie.")
        tmp=self.local.with_suffix(".incoming")
        try:
            shutil.copyfile(path,tmp)
            verify_db(tmp)
            os.replace(tmp,self.local)
            self.rev=rev
        finally:
            tmp.unlink(missing_ok=True)

    def publish(self,old,lock):
        # Confirm current generation immediately before publication.
        self.check_release()
        os.fsync(lock.fileno())
        if self.latest()[0]!=old: raise StoreError("W międzyczasie zmieniono dane. Odśwież i sprawdź wpis.")
        verify_db(self.local)
        new=old+1
        dest=self.snapshots/f"{new:016}.db"
        tmp=self.snapshots/f".{uuid.uuid4().hex}.part"
        try:
            with open(self.local,"rb") as source, open(tmp,"xb") as target:
                shutil.copyfileobj(source,target)
                target.flush(); os.fsync(target.fileno())
            if digest(tmp)!=digest(self.local): raise StoreError("Kopia na dysku jest niekompletna.")
            # No overwrite: Windows rename fails if the destination exists;
            # Linux hard link provides the same atomic no-clobber publication for tests.
            if os.name=="nt": os.rename(tmp,dest)
            else: os.link(tmp,dest); tmp.unlink()
            if self.latest()[0]!=new or digest(dest)!=digest(self.local):
                raise StoreError("Nie można potwierdzić zapisu. Sprawdź najnowszy stan przed ponowieniem.")
            self.rev=new
        finally:
            try: tmp.unlink(missing_ok=True)
            except OSError: pass
        # Keep all immutable generations for the pilot. A daily copy is supplementary.
        daily=self.backups/(datetime.date.today().isoformat()+".db")
        if not daily.exists():
            stage=self.backups/("."+uuid.uuid4().hex+".part")
            try:
                with open(dest,"rb") as s,open(stage,"xb") as t:
                    shutil.copyfileobj(s,t); t.flush(); os.fsync(t.fileno())
                if os.name=="nt": os.rename(stage,daily)
                else: os.link(stage,daily)
            except OSError:
                # The confirmed generation itself remains a recoverable backup.
                pass
            finally:
                try: stage.unlink(missing_ok=True)
                except OSError: pass
        return new

    def initialize(self, make_db):
        with self.lock() as lock:
            self.check_release()
            rev,path=self.latest()
            marker=self.shared/"utworzono.txt"
            if path:
                self.pull(rev,path)
                if not marker.exists(): marker.write_text("TEST",encoding="utf-8")
                return False
            if marker.exists(): raise StoreError("Brak migawek istniejącej bazy. Nie wolno rozpocząć od zera.")
            self.local.unlink(missing_ok=True)
            make_db()
            self.publish(0,lock)
            marker.write_text("TEST",encoding="utf-8")
            return True

    def call(self, operation):
        with self.lock() as lock:
            self.check_release()
            rev,path=self.latest()
            self.pull(rev,path)
            before=digest(self.local)
            try:
                status,body=operation()
                if status>=500:
                    self.rev=None
                    return status,body
                if digest(self.local)!=before: self.publish(rev,lock)
                return status,body
            except BaseException:
                # Never reuse a dirty local working file after an uncertain result.
                self.rev=None
                raise
