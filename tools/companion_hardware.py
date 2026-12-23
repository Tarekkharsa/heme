# Stand-ins for the system services behind the hardware actions, for tools/companion_test.mjs. They run on a private D-Bus.
#   companion_hardware.py STATE LOG SERVICE...
# STATE is a JSON file that the test writes and these services read again for every call. LOG gets one JSON line for each thing done.
import dbus, dbus.service, dbus.mainloop.glib, json, os, sys
from gi.repository import GLib

dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
b = dbus.SessionBus()
state_file, log_file, wanted = sys.argv[1], sys.argv[2], sys.argv[3:]
PROPS = "org.freedesktop.DBus.Properties"

def log(*a):
    with open(log_file, "a") as f: f.write(json.dumps(a) + "\n")
def state():
    with open(state_file) as f: return json.load(f)
def change(part, **more):
    all = state()
    all[part].update(more)
    with open(state_file + ".new", "w") as f: json.dump(all, f)
    os.rename(state_file + ".new", state_file)
def wrap(x):
    if isinstance(x, dict): return dbus.Dictionary({k: wrap(y) for k, y in x.items()}, signature="sv")
    if isinstance(x, list): return dbus.Array([wrap(y) for y in x], signature="a{sv}" if x and isinstance(x[0], dict) else "s")
    return x
def plain(x):
    if isinstance(x, dict): return {str(k): plain(y) for k, y in x.items()}
    if isinstance(x, list): return [plain(y) for y in x]
    if isinstance(x, dbus.Boolean): return bool(x)
    if isinstance(x, int): return int(x)
    return str(x)
def gone(sender, do):
    """The real services end what belongs to a program when its connection ends. That is what these tests are about."""
    holder = []
    def owner(name):
        if name == "" and holder: holder.pop().cancel(); do()
    holder.append(b.watch_name_owner(sender, owner))

class Service(dbus.service.Object):
    def values(self, face): return {}
    def put(self, face, name, value): raise dbus.DBusException("read only")
    @dbus.service.method(PROPS, in_signature="ss", out_signature="v")
    def Get(self, face, name):
        all = self.values(face)
        if name not in all: raise dbus.DBusException("no " + name)
        return wrap(all[name])
    @dbus.service.method(PROPS, in_signature="s", out_signature="a{sv}")
    def GetAll(self, face): return wrap(self.values(face))
    @dbus.service.method(PROPS, in_signature="ssv")
    def Set(self, face, name, value): self.put(face, name, plain(value))

PPD = "org.freedesktop.UPower.PowerProfiles"
class Profiles(Service):
    holds, count = {}, 0
    def now(self):
        held = [p for p, _ in self.holds.values()] + state()["ppd"].get("others", [])
        return "power-saver" if "power-saver" in held else held[0] if held else state()["ppd"]["base"]
    def values(self, face):
        return {"ActiveProfile": self.now(), "Profiles": [{"Profile": p} for p in state()["ppd"]["has"]], "PerformanceDegraded": state()["ppd"].get("degraded", "")}
    def put(self, face, name, value):
        change("ppd", base=value); log("mode", value)
        for cookie in list(self.holds): self.drop(cookie)
    def drop(self, cookie):
        if self.holds.pop(cookie, None): log("released", self.now()); self.ProfileReleased(cookie)
    @dbus.service.signal(PPD, signature="u")
    def ProfileReleased(self, cookie): pass
    @dbus.service.method(PPD, in_signature="sss", out_signature="u", sender_keyword="s")
    def HoldProfile(self, profile, why, app, s=None):
        if profile not in ("power-saver", "performance"): raise dbus.DBusException("only these two")
        Profiles.count += 1; cookie = Profiles.count
        self.holds[cookie] = (str(profile), str(why)); log("held", profile, why)
        gone(s, lambda: self.drop(cookie))
        return dbus.UInt32(cookie)
    @dbus.service.method(PPD, in_signature="u")
    def ReleaseProfile(self, cookie): self.drop(cookie)

class Tuned(Service):
    C = "com.redhat.tuned.control"
    @dbus.service.method(C, out_signature="as")
    def profiles(self): return state()["tuned"]["has"]
    @dbus.service.method(C, out_signature="s")
    def active_profile(self): return state()["tuned"]["now"]
    @dbus.service.method(C, in_signature="s", out_signature="(bs)")
    def switch_profile(self, name): change("tuned", now=str(name)); log("tuned", name); return (True, "OK")

NM = "org.freedesktop.NetworkManager"
class Network(Service):
    def __init__(self, path): self.at = path; super().__init__(b, path)
    def put(self, face, name, value): change("nm", wireless=value); log("wifi", value)
    def values(self, face):
        nm, at = state()["nm"], self.at
        if at == "/org/freedesktop/NetworkManager":
            up = nm.get("uplink")
            return {"Devices": ["/D/%d" % i for i in range(len(nm["devices"]))], "PrimaryConnection": "/A/%d" % up if up is not None else "/", "WirelessEnabled": nm["wireless"], "WirelessHardwareEnabled": nm.get("switch", True)}
        kind, i = at[1], at[3:]
        if at == "/A/hot": return {"State": nm.get("hotspot", 4), "Connection": "/C/hot", "Devices": []}
        if kind == "A": return {"State": 2, "Connection": "/C/" + i, "Devices": ["/D/" + i]}
        one = nm["devices"][int(i)]
        if kind == "I": return {"AddressData": [{"address": one["address"], "prefix": 24}]}
        if kind == "P": return {"Frequency": one.get("frequency", 0)}
        if face.endswith("Wireless"): return {"WirelessCapabilities": one.get("can", 0x68), "ActiveAccessPoint": "/P/" + i if one.get("frequency") else "/"}
        up = "address" in one
        return {"Interface": one["name"], "IpInterface": one["name"] if up else "", "DeviceType": one["type"], "State": 100 if up else 30, "ActiveConnection": "/A/" + i if up else "/", "Ip4Config": "/I/" + i if up else "/", "Ip6Config": "/"}
class Manager(Network):
    @dbus.service.method(NM, out_signature="a{ss}")
    def GetPermissions(self): return {NM + "." + p: state()["nm"].get("may", "yes") for p in ("wifi.share.protected", "network-control", "settings.modify.own", "enable-disable-wifi")}
    @dbus.service.method(NM, in_signature="a{sa{sv}}ooa{sv}", out_signature="ooa{sv}", sender_keyword="s")
    def AddAndActivateConnection2(self, settings, device, target, options, s=None):
        log("open", plain(settings), device, plain(options))
        change("nm", hotspot=4 if state()["nm"].get("fails") else 2)
        def end():
            if state()["nm"]["hotspot"] == 2: change("nm", hotspot=4); log("closed with its program")
        gone(s, end)
        return dbus.ObjectPath("/C/hot"), dbus.ObjectPath("/A/hot"), dbus.Dictionary({}, signature="sv")
    @dbus.service.method(NM, in_signature="o")
    def DeactivateConnection(self, path): change("nm", hotspot=4); log("close", path)
    @dbus.service.method(NM, in_signature="ooo", out_signature="o")
    def ActivateConnection(self, connection, device, target): log("join", connection, device); return dbus.ObjectPath("/A/0")

class Blue(Service):
    def put(self, face, name, value): change("bluez", on=value); log("bluetooth", value)
    def values(self, face): return {"Powered": state()["bluez"]["on"]}
class BlueRoot(Service):
    @dbus.service.method("org.freedesktop.DBus.ObjectManager", out_signature="a{oa{sa{sv}}}")
    def GetManagedObjects(self):
        return {"/org/bluez/hci0": {"org.bluez.Adapter1": wrap({"Powered": state()["bluez"]["on"]})}, "/org/bluez/hci0/dev_1": {"org.bluez.Device1": wrap({"Connected": True})}}

class Power(Service):
    def values(self, face): return state()["upower"]

L = "org.freedesktop.login1"
class Login(Service):
    @dbus.service.method(L + ".Manager", out_signature="s")
    def CanSuspend(self): return state()["logind"]["can"]
    @dbus.service.method(L + ".Manager", in_signature="b")
    def Suspend(self, ask): log("suspend", bool(ask))
    @dbus.service.method(L + ".Manager", out_signature="a(ssssuu)")
    def ListInhibitors(self): return dbus.Array([tuple(one) for one in state()["logind"]["locks"]], signature="(ssssuu)")
class Session(Service):
    @dbus.service.method(L + ".Session", in_signature="ssu")
    def SetBrightness(self, kind, name, level):
        log("light", kind, name, int(level))
        with open(os.path.join(state()["logind"]["sys"], "class", kind, name, "brightness"), "w") as f: f.write(str(int(level)))

I = "org.freedesktop.portal.Inhibit"
class Portal(Service):
    def values(self, face): return {"version": 3} if face == I else {}
    @dbus.service.method(I, in_signature="sua{sv}", out_signature="o", sender_keyword="s")
    def Inhibit(self, window, flags, options, s=None):
        log("awake", int(flags), str(options["reason"])); gone(s, lambda: log("not awake"))
        return dbus.ObjectPath("/x")

all = {
    "ppd": (PPD, lambda: [Profiles(b, "/org/freedesktop/UPower/PowerProfiles")]),
    "tuned": ("com.redhat.tuned", lambda: [Tuned(b, "/Tuned")]),
    "nm": (NM, lambda: [Manager("/org/freedesktop/NetworkManager"), Network("/A/hot")] + [Network("/%s/%d" % (k, i)) for k in "DAIP" for i in range(4)]),
    "bluez": ("org.bluez", lambda: [BlueRoot(b, "/"), Blue(b, "/org/bluez/hci0")]),
    "upower": ("org.freedesktop.UPower", lambda: [Power(b, "/org/freedesktop/UPower/devices/DisplayDevice")]),
    "logind": (L, lambda: [Login(b, "/org/freedesktop/login1"), Session(b, "/org/freedesktop/login1/session/auto")]),
    "portal": ("org.freedesktop.portal.Desktop", lambda: [Portal(b, "/org/freedesktop/portal/desktop")]),
}
kept = [(dbus.service.BusName(all[one][0], b), all[one][1]()) for one in wanted]
log("ready")
GLib.MainLoop().run()
