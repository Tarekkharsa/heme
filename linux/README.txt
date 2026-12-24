Heme on Linux
=============

This partition starts the machine. Settings may be put into the folder "heme" here, or beside the
ledger on the other partition (HEME-DATA), which goes first. Each is a plain text file with no
ending such as .txt. They are read when the machine starts.

  wifi     the network's name on the first line, its password on the second;
           an empty line and another pair for each further network.
           Not needed: type "wifi" in Heme and choose yours there
  country  two letters, such as DE, for the Wi-Fi rules where you are
  layout   us, uk, de, fr, es or dvorak
  zone     hours east of UTC, such as +4 or -3:30
  name     what this device is called
  scale    how large the letters are: 1, 2, 3 and so on
  turn     0, 90, 180 or 270, when the picture is not the right way up
  hub      HOST:PORT of your own hub
  lock     password: the ledger is sealed with a password, asked at every start
  updates  an address where Heme may look for a signed new version, once a day
           (it always asks first)

Black screen? Press a key right after switching on and choose "simple graphics".

licences/NOTICE.md says which free software is in here and where its source is.
