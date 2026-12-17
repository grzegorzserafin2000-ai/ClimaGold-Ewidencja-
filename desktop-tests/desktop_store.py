"""Experimental SMB store: SQLite only on the local PC; immutable network snapshots."""
from pathlib import Path
import contextlib, hashlib, os, re, shutil, sqlite3, threading, time, uuid, datetime, json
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
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='hall_state'").fetchone(): raise StoreError("Nieprawidłowa baza ewidencji.")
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
        self.cached_sha=None
        self.expected_sha=None
        self.store_id=None
        self.highest_seen=0
        self.backup_ok=None
        self.head=self.shared/"aktualna_migawka.json"
        self.identity=self.shared/"identyfikator.txt"

    def atomic_text(self,path,text):
        tmp=path.parent/("."+uuid.uuid4().hex+".part")
        try:
            with open(tmp,"x",encoding="utf-8",newline="\n") as f:
                f.write(text);f.flush();os.fsync(f.fileno())
            os.replace(tmp,path)
        finally:
            tmp.unlink(missing_ok=True)

    def check_identity(self,create=False):
        try: identifier=self.identity.read_text(encoding="utf-8").strip()
        except FileNotFoundError:
            if not create or self.store_id is not None:
                raise StoreError("Nie znaleziono identyfikatora wspólnej bazy.")
            identifier=uuid.uuid4().hex
            self.atomic_text(self.identity,identifier+"\n")
            identifier=self.identity.read_text(encoding="utf-8").strip()
        if not re.fullmatch(r"[a-f0-9]{32}",identifier):
            raise StoreError("Nieprawidłowy identyfikator wspólnej bazy.")
        if self.store_id is not None and identifier!=self.store_id:
            raise StoreError("Zmienił się folder wspólnej bazy. Przerwano operacje.")
        self.store_id=identifier
        return identifier

    def read_head(self):
        try: h=json.loads(self.head.read_text(encoding="utf-8"))
        except FileNotFoundError: return None
        if not isinstance(h,dict) or h.get("id")!=self.store_id or type(h.get("revision")) is not int or h["revision"]<1 or not re.fullmatch(r"[0-9a-f]{64}",str(h.get("sha256",""))):
            raise StoreError("Nieprawidłowy wskaźnik wspólnej bazy.")
        return h

    def write_head(self,rev,sha):
        self.atomic_text(self.head,json.dumps({"id":self.store_id,"revision":rev,"sha256":sha},sort_keys=True))
        h=self.read_head()
        if not h or h["revision"]!=rev or h["sha256"]!=sha:
            raise StoreError("Nie potwierdzono aktualnej migawki.")
        self.expected_sha=sha
        self.highest_seen=max(self.highest_seen,rev)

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
        # SMB directory enumerations can be cached. Read the fixed head file directly
        # on every operation; also inspect immutable generations for interrupted commits.
        h=self.read_head()
        files=[(int(p.stem),p) for p in self.snapshots.iterdir() if re.fullmatch(r"[0-9]{16}\.db",p.name)]
        rev,path=max(files,default=(0,None),key=lambda p:p[0])
        if h and h["revision"]>=rev:
            rev=h["revision"]
            path=self.snapshots/f"{rev:016}.db"
        # Probe the next deterministic filename as well (directory cache may be stale).
        while rev and (nxt:=self.snapshots/f"{rev+1:016}.db").is_file():
            rev,path=rev+1,nxt
        if rev<self.highest_seen:
            raise StoreError("Dysk zgłosił starszą wersję danych. Nie wolno zapisywać.")
        self.expected_sha=h["sha256"] if h and h["revision"]==rev else None
        if rev:self.highest_seen=max(self.highest_seen,rev)
        return rev,path

    def pull(self,rev,path):
        if not path: raise StoreError("Brak danych ewidencji. Nie utworzono pustej bazy w zastępstwie.")
        if self.rev==rev and self.expected_sha and self.cached_sha==self.expected_sha and self.local.is_file() and digest(self.local)==self.cached_sha: return
        tmp=self.local.with_suffix(".incoming")
        try:
            shutil.copyfile(path,tmp)
            sha=digest(tmp)
            if self.expected_sha and sha!=self.expected_sha:
                raise StoreError("Wspólny plik ma inną sumę kontrolną niż wskaźnik.")
            verify_db(tmp)
            os.replace(tmp,self.local)
            self.rev=rev
            self.cached_sha=sha
            # Migration from 1.0.0, or recovery of an immutable generation after
            # interrupted pointer publication. The existing database is untouched.
            if not self.expected_sha:self.write_head(rev,sha)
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
            sha=digest(self.local)
            if self.latest()[0]>new or digest(dest)!=sha:
                raise StoreError("Nie można potwierdzić zapisu. Sprawdź najnowszy stan przed ponowieniem.")
            self.write_head(new,sha)
            self.rev=new
            self.cached_sha=sha
        finally:
            try: tmp.unlink(missing_ok=True)
            except OSError: pass
        # Maintain the latest copy for each day, plus recent immutable generations.
        # Rotate only after confirming that the separate daily backup is complete.
        daily=self.backups/(datetime.date.today().isoformat()+".db")
        stage=self.backups/("."+uuid.uuid4().hex+".part")
        try:
            with open(dest,"rb") as source,open(stage,"xb") as target:
                shutil.copyfileobj(source,target);target.flush();os.fsync(target.fileno())
            if digest(stage)!=self.cached_sha:raise StoreError("Niezgodna kopia dzienna.")
            os.replace(stage,daily)
            if digest(daily)!=self.cached_sha:raise StoreError("Nie potwierdzono kopii dziennej.")
            self.backup_ok=True
            older=sorted((p for p in self.snapshots.iterdir() if re.fullmatch(r"[0-9]{16}\.db",p.name)),key=lambda p:p.name)
            for p in older[:-80]:
                if p!=dest:
                    try:p.unlink()
                    except OSError:pass
            limit=datetime.date.today()-datetime.timedelta(days=90)
            for p in self.backups.iterdir():
                if re.fullmatch(r"\d{4}-\d{2}-\d{2}\.db",p.name):
                    try:
                        if datetime.date.fromisoformat(p.stem)<limit:p.unlink()
                    except (ValueError,OSError):pass
        except (OSError,StoreError):
            self.backup_ok=False # Immutable confirmed generation is still preserved.
        finally:
            try:stage.unlink(missing_ok=True)
            except OSError:pass
        return new

    def initialize(self, make_db):
        with self.lock() as lock:
            self.check_release()
            self.check_identity(create=True)
            rev,path=self.latest()
            marker=self.shared/"utworzono.txt"
            if path:
                self.pull(rev,path)
                if not marker.exists(): marker.write_text("CLIMAGOLD",encoding="utf-8")
                return False
            if marker.exists(): raise StoreError("Brak migawek istniejącej bazy. Nie wolno rozpocząć od zera.")
            self.local.unlink(missing_ok=True)
            make_db()
            self.publish(0,lock)
            marker.write_text("CLIMAGOLD",encoding="utf-8")
            return True

    def call(self, operation):
        with self.lock() as lock:
            self.check_release()
            self.check_identity()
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
