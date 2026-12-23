#!/usr/bin/env python3
"""Signs Heme updates. For the maintainer: the private key is made and kept by them, never in the repository.

  sign.py keygen KEYFILE                         makes a key (Ed25519), prints the public half
  sign.py public KEYFILE                         prints the public half again
  sign.py stamp PROGRAM --public HEX --version V  puts the public key and the version into a built program
  sign.py manifest KEYFILE --version V --kind K FILE...   prints a signed manifest for these files
  sign.py check MANIFEST --public HEX [FOLDER]   checks a manifest, and the files beside it

A release: build, stamp every program and image with the same public key and the new version, sign a
manifest for each kind (heme-linux-x64, heme-image-x64, …), and put the manifests and files at one
address. docs/DESIGN.md "Updates" says what a program does with them."""
import hashlib, os, sys
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

ROOT = os.path.realpath(os.path.join(os.path.dirname(__file__), ".."))
MAGIC = b"HEMESTAMP1".ljust(16, b"\0")


def fail(why):
    sys.exit(f"sign.py: {why}")


def load(keyfile):
    with open(keyfile, "rb") as f: return serialization.load_pem_private_key(f.read(), None)


def public_hex(key):
    return key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw).hex()


def keygen(path):
    path = os.path.realpath(path)
    if path == ROOT or path.startswith(ROOT + os.sep): fail("the key must not be in the repository; keep it somewhere of your own")
    key = Ed25519PrivateKey.generate()
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)  # never over another key
    with os.fdopen(fd, "wb") as f: f.write(pem)
    print(public_hex(key))


def stamp(program, public, version):
    key = bytes.fromhex(public)
    if len(key) != 32: fail("the public key is 64 hex digits")
    if not version or len(version) > 23 or not all(c.isdigit() or c == "." for c in version): fail("a version is numbers and dots")
    data = bytearray(open(program, "rb").read())
    at = data.find(MAGIC)
    if at < 0 or data.find(MAGIC, at + 1) >= 0: fail(f"{program} has no single stamp to fill")
    data[at + 16:at + 48] = key
    data[at + 48:at + 72] = version.encode().ljust(24, b"\0")
    with open(program, "r+b") as f: f.write(data)


def manifest(keyfile, version, kind, files):
    key = load(keyfile)
    text = f"heme update 1\nversion {version}\nkind {kind}\n"
    for path in files:
        data = open(path, "rb").read()
        text += f"file {os.path.basename(path)} {len(data)} {hashlib.sha256(data).hexdigest()}\n"
    return text + f"signature {key.sign(text.encode()).hex()}\n"


def check(path, public, folder=None):
    text = open(path, "rb").read()
    cut = text.rfind(b"\nsignature ") + 1
    if cut <= 0: fail("not signed")
    try: Ed25519PublicKey.from_public_bytes(bytes.fromhex(public)).verify(bytes.fromhex(text[cut + 10:].strip().decode()), text[:cut])
    except Exception: fail("the signature doesn't fit this key")
    folder = folder or os.path.dirname(os.path.abspath(path))
    for line in text[:cut].decode().splitlines():
        if line.startswith("file "):
            _, name, size, sha = line.split()
            data = open(os.path.join(folder, name), "rb").read()
            if len(data) != int(size) or hashlib.sha256(data).hexdigest() != sha: fail(f"{name} is not what was signed")
    print("good")


def option(args, name):
    if name not in args: fail(f"{name} is missing")
    i = args.index(name); value = args[i + 1]; del args[i:i + 2]; return value


def main(args):
    if not args: print(__doc__); return
    what, rest = args[0], args[1:]
    if what == "keygen" and len(rest) == 1: keygen(rest[0])
    elif what == "public" and len(rest) == 1: print(public_hex(load(rest[0])))
    elif what == "stamp": public, version = option(rest, "--public"), option(rest, "--version"); [stamp(p, public, version) for p in rest]
    elif what == "manifest": version, kind = option(rest, "--version"), option(rest, "--kind"); sys.stdout.write(manifest(rest[0], version, kind, rest[1:]))
    elif what == "check": public = option(rest, "--public"); check(rest[0], public, rest[1] if len(rest) > 1 else None)
    else: print(__doc__); sys.exit(2)


if __name__ == "__main__": main(sys.argv[1:])
