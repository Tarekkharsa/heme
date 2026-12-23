# What one device can lend another

A research note from December 2026: which parts of its hardware a device can honestly lend another one today, how, and what each system forbids.
"Heme" says what is there already. Links lead to the source of each claim. Apple's forum answers were read only as excerpts.

## In short

- **A computer can lend almost anything. A phone lends what its owner allows each time, and an iPhone lends little.**
- **No ordinary app can switch on a phone's hotspot.** From the phone, the person does it by hand. From a Linux computer, Heme can: `share_internet`.
- **No ordinary app can send a whole phone's traffic elsewhere** without the system's own VPN permission.
- **Next, in this order:** the computer's screen on the phone, the phone's camera and microphone for the computer, the phone's position for the computer.

## Part by part

| Part | From a computer | From an Android phone | From an iPhone | Heme |
| --- | --- | --- | --- | --- |
| Internet | A hotspot through NetworkManager | The person switches the hotspot on. An app cannot | The same | `share_internet` on Linux. A lender also fetches web pages for devices that cannot |
| Screen | The desktop's portal, after a yes | A yes before every session | The person starts it from the system's own button | One picture for a question: `look_at_screen` |
| Camera | Any program that may use it | As a USB webcam on some phones, or through an app or web page | To a Mac only, or through an app or web page | No |
| Microphone | The same | An app or web page, after a yes | The same | Yes: words spoken into a phone are written down by a computer |
| Speaker | Easy | Easy | Easy, after a touch | Yes: a computer makes the voice, the phone plays it |
| Keyboard | Easy | An app can be a Bluetooth keyboard | An app cannot | Yes: keys steer another Heme device, hands type into a normal computer |
| Storage | Easy | Files the person picks | Files the person picks | Yes: the circle's files, and the shelves of allowed computers |
| Processor | Easy | Only while the system lets the app run | Hardly in the background | Only for single jobs: speech, widgets, helpers |
| AI model | Easy | Small ones | Small ones | Yes: a device with a model answers for the others |
| Position | Mostly a guess from Wi-Fi | Good, after a yes | Good, after a yes | No |
| Battery | By cable | By cable, on many phones | By cable, small devices | Only watched: `hardware`, `power_mode` |

## Internet

- **Android.** The call that starts tethering, [TetheringManager](https://developer.android.com/reference/android/net/TetheringManager), became public in Android 16, but not for everybody.
  [The service behind it](https://android.googlesource.com/platform/packages/modules/Connectivity/+/refs/heads/main/Tethering/src/com/android/networkstack/tethering/TetheringService.java)
  lets in only apps of the system, of the carrier, or of a company that owns the phone, and its comments say that it wants to keep other apps out. What an ordinary app can open is a
  [local-only hotspot](https://developer.android.com/develop/connectivity/wifi/localonlyhotspot), which has no internet.
- **iOS.** Apple's engineers say that no app can switch on Personal Hotspot, or ask whether it is on ([one](https://developer.apple.com/forums/thread/113933), [two](https://developer.apple.com/forums/thread/749966), [three](https://developer.apple.com/forums/thread/802003)).
- **All of a phone's traffic** goes elsewhere only through a VPN. Android asks the person in [a dialog of its own](https://developer.android.com/develop/connectivity/vpn), and only one VPN can be on at a time.
  iOS needs [a packet tunnel with an entitlement from Apple](https://developer.apple.com/documentation/networkextension/nepackettunnelprovider). A web page cannot do either.
- **Linux.** NetworkManager opens a hotspot for the person at the computer without root. One interface is either in a network or a hotspot, so a computer that is online over its only Wi-Fi interface has nothing left to share.
  [Its D-Bus interface](https://networkmanager.dev/docs/api/latest/gdbus-org.freedesktop.NetworkManager.html) lets the hotspot end together with the program that opened it, and Heme uses that.

## Screen

- **Android** asks [before every session](https://developer.android.com/media/grow/media-projection). Sound of other apps needs [the same yes and the microphone permission](https://developer.android.com/media/platform/av-capture), and those apps can say no.
- **iOS** shows the whole screen only through an extension that the person starts from [the system's own button](https://developer.apple.com/documentation/replaykit/rpsystembroadcastpickerview). Developers report [a limit of 50 MB](https://developer.apple.com/forums/thread/651367) for it.
- **In a browser** [getDisplayMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia) works on computers, and [not in Safari on iOS](https://caniuse.com/mdn-api_mediadevices_getdisplaymedia).
- **Linux on Wayland** gives a program the screen through the desktop portal after a yes. The same portal session can press keys, which Heme's typing uses already.

## Camera and microphone

- **Android 14 and later** can be [a normal USB webcam](https://source.android.com/docs/core/camera/webcam), also for Linux, when the maker of the phone turned that on. The person picks it in the USB settings.
- **An iPhone** is a camera [for a Mac](https://support.apple.com/102546) and for no other computer without an extra app.
- **A web page** gets both after a yes, but [only over HTTPS or on the same device](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). A Heme page from `http://192.168…` gets neither. The Android app does not have that limit.
- **On the computer's side** PipeWire can offer [a virtual camera](https://ideasonboard.com/news/pipewire-is-the-new-v4l2loopback) without a kernel module. It works in Firefox; for Chrome we found nothing sure.

## Keyboard

- An Android app can be [a Bluetooth keyboard or mouse](https://developer.android.com/reference/android/bluetooth/BluetoothHidDevice) for a computer that has no Heme at all.
- An iOS app [may not](https://developer.apple.com/forums/thread/733916).

## Position

- Programs on Linux ask GeoClue, which reads positions [from the local network](https://evertpot.com/broadcasting-gps-on-local-network/) when a device announces them there ([more](https://hackaday.com/2026/05/08/broadcasting-gps-on-the-local-network-to-help-geoclue-find-you/)). That is plain text for everybody in the network, so Heme would send it through the circle and hand it over only on the computer itself.
- A web page needs [HTTPS and a yes](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API).

## Battery

Energy goes only through a cable. USB-C lets two devices agree on who gives, and Linux shows it as [`power_role`](https://www.kernel.org/doc/Documentation/ABI/testing/sysfs-class-typec); changing it needs root.
What Heme can do is spend less: let the device on a cable do the work of the one on a battery. `hardware` tells which one that is.

## Worth building next

1. **The computer's screen on the phone, to look at and touch.** One yes on the desktop's portal, then pictures through the circle and touches back through hands. It is the most useful one, because it covers everything no action exists for.
   Hard: pictures that are small and fast enough, and a clear sign on the computer while somebody watches.
2. **The phone's camera and microphone for the computer.** Every phone has a better camera than a laptop. It needs the Android app, or HTTPS in the browser, and a virtual camera in PipeWire.
   Hard: delay, and that not every program sees such a camera.
3. **The phone's position for the computer.** Small: a few bytes a minute, after a yes on the phone, handed to GeoClue on the computer. Maps, weather and the time zone then fit.

Not worth it now: a hotspot from the phone (forbidden), a whole phone's traffic over another device (a VPN app of its own, with all its duties), and lending the processor for anything (single jobs, as now, are easier to make safe).
