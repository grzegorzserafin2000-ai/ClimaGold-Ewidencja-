"""Cross-process test of the share protocol using synthetic records, Windows NTFS."""
from pathlib import Path
import tempfile, sqlite3, multiprocessing, hashlib
from desktop_store import SharedStore

def init(path):
    db=sqlite3.connect(path)
    db.execute("CREATE TABLE hall_state(id INTEGER PRIMARY KEY, name TEXT)")
    db.commit();db.close()
def worker(shared,dir,n):
    store=SharedStore(shared,Path(dir)/"local.db")
    store.initialize(lambda:init(store.local))
    for i in range(5):
        def op():
            db=sqlite3.connect(store.local)
            db.execute("INSERT INTO hall_state(name) VALUES(?)",(f"{n}-{i}",))
            db.commit();db.close()
            return 200,{}
        status,_=store.call(op)
        assert status==200

if __name__=="__main__":
    with tempfile.TemporaryDirectory() as td:
        r=Path(td); s=r/"shared"; s.mkdir()
        ps=[multiprocessing.Process(target=worker,args=(s,r/str(i),i)) for i in range(2)]
        for p in ps:p.start()
        for p in ps:
            p.join(60)
            if p.is_alive(): p.kill(); raise RuntimeError("timeout")
            assert p.exitcode==0,p.exitcode
        latest=sorted((s/"Migawki").glob("*.db"))[-1]
        db=sqlite3.connect(latest)
        assert db.execute("SELECT COUNT(*) FROM hall_state").fetchone()[0]==10
        assert db.execute("PRAGMA quick_check").fetchall()==[("ok",)]
        db.close()
        assert len(list((s/"Migawki").glob("*.db")))==11
        print("PASS: two Windows processes, 10 writes, no missing/overwritten records")
