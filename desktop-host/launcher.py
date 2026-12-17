"""Portable Windows host. App release assets live beside the EXE, not inside it."""
import os, sys, json, shutil, hashlib, re, tempfile, pathlib, traceback, ctypes
import tkinter as tk
from tkinter import messagebox, simpledialog, filedialog
import webview
# Include the stdlib modules consumed by the externally versioned app.
import sqlite3, http.server, urllib.parse, configparser, datetime, secrets, hmac
import mimetypes, base64, ssl, threading, zipfile, subprocess, getpass, contextlib
import socket, uuid, logging, http.client, time, importlib, csv, io, collections
from pathlib import Path, PurePosixPath

def sha(path):
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def verified(folder, files):
    try:
        if not folder.is_dir():return False
        actual={p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()}
        if actual!=set(files):return False
        return all(not (folder / p).is_symlink() and (folder / p).is_file() and sha(folder / p) == digest for p,digest in files.items())
    except OSError:
        return False

def get_release(root):
    manifest = json.loads((root / "Wersje" / "aktualna.json").read_text(encoding="utf-8-sig"))
    version = manifest["version"]
    if not isinstance(version,str) or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+",version):
        raise ValueError("Nieprawidłowa wersja.")
    files = manifest["files"]
    if not isinstance(files,dict) or not files or "desktop_app.py" not in files: raise ValueError("Brak plików wydania.")
    for name,digest in files.items():
        p=PurePosixPath(name)
        if p.is_absolute() or any(x in (".","..") for x in p.parts) or "\\" in name or ":" in name or str(p)!=name or not re.fullmatch(r"[0-9a-f]{64}",digest):
            raise ValueError("Nieprawidłowy manifest.")
    key=hashlib.sha256(os.path.normcase(str(root)).encode()).hexdigest()[:16]
    base=Path(os.environ["LOCALAPPDATA"])/"ClimaGold-Ewidencja"/key
    cache=base/"wersje"
    cache.mkdir(parents=True,exist_ok=True)
    identity=hashlib.sha256(json.dumps(files,sort_keys=True).encode()).hexdigest()[:12]
    destination=cache/(version+"-"+identity)
    if not verified(destination,files):
        if destination.exists(): raise OSError("Lokalne pliki wydania zostały zmienione. Skontaktuj się z IT.")
        stage=Path(tempfile.mkdtemp(prefix="pobieranie-",dir=cache))
        try:
            for name in files:
                target=stage/name; target.parent.mkdir(parents=True,exist_ok=True)
                shutil.copyfile(root/"Wersje"/version/name,target)
            if not verified(stage,files): raise OSError("Niepełna aktualizacja. Uruchom program ponownie.")
            try: stage.rename(destination)
            except OSError:
                if not verified(destination,files): raise
        finally:
            shutil.rmtree(stage,ignore_errors=True)
    return destination,base,version

def main():
    if "--self-test" in sys.argv:
        return
    root=Path(sys.executable if getattr(sys,"frozen",False) else __file__).resolve().parent
    if os.name=="nt":
        try:ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("ClimaGold.Ewidencja.Desktop")
        except Exception:pass
    ui=tk.Tk(); ui.withdraw()
    try:
        if not (root/"CLIMAGOLD.txt").is_file(): raise RuntimeError("Nie znaleziono plików aplikacji. Rozpakuj całą paczkę i uruchom ClimaGold.exe w jej folderze.")
        release,base,version=get_release(root)
        sys.dont_write_bytecode=True
        sys.path.insert(0,str(release))
        import desktop_app
        desktop_app.start(root,base,version,ui)
    except Exception as e:
        try:
            logs=Path(os.environ.get("LOCALAPPDATA",tempfile.gettempdir()))/"ClimaGold-Ewidencja"
            logs.mkdir(exist_ok=True)
            with (logs/"blad.txt").open("a",encoding="utf-8") as f: f.write(traceback.format_exc()+"\n")
        except Exception: pass
        try: messagebox.showerror("Clima Gold — Ewidencja",str(e),parent=ui)
        except Exception: pass
    finally:
        try: ui.destroy()
        except Exception: pass
if __name__=="__main__": main()
