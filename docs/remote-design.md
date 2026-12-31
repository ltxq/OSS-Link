# Remote: design

An Android app that shows and controls the phone in the game, and lends it a real camera and microphone.
Status: the game's side, the app's page and the server in between are built; the Android shell compiles into an APK
that was never tried on a real phone. iOS is not planned.

## Why
Use the phone of OSS Phone from the sofa or the bus, and make its video calls real ones: a friend sees and hears you, not
only your player.

## How it connects
WebRTC for home and for outside, which OSS Phone's calls use already (hidden browser page, PeerJS to find each other,
STUN). At home the two talk straight over the Wi-Fi, outside straight over the internet. Where a network does not let that
through, a Minecraft server with OSS Link can be the one in between (`calls-port`, off unless its owner switches it on;
decided 2026-12-26). It is a TURN server on one port of its own (UDP), only for players who are on that server right now,
with a limit for each. Only the game needs it: the app finds the game's address there and needs no password for it. The
same way serves calls between players. The server sees encrypted data only.

- Pairing: Settings > Real Phone in the game's phone shows a QR code, good once and for two minutes. It carries the address and a
  key. Both sides keep keys; each connection proves them, as contacts do now.
- Off until it is switched on. Paired phones are listed and can be removed. Who has the app can read the chats.
- How it is proved: the app connects to the game's random name on the signaling server. Both send a random number, then an
  HMAC-SHA-256 under the shared key over both numbers and both DTLS certificates, so nobody in between can take part. The key
  of a paired phone is made from the QR code's one and those numbers; it is never sent.
- One app at a time: the newest takes over.
- The game must be running with the phone's hidden browser on. The PC does not wake up.

## What goes over it
| What | Way |
|---|---|
| Screen of the game's phone | painted by the mod's own canvas, also while the phone is put away. Each picture is VP8 over a data channel and shown as soon as it is there; a video track is the fallback (WebView keeps several pictures of a video back to make it even: about 300 ms from touch to picture on one PC, against about 40 ms). Each picture says when it was drawn, and the app shows it at its turn, at most 20 ms later, so that they come evenly; the first one after a rest is shown at once. The game draws as many pictures a second as the real phone shows (60 to 120), fewer if the line or a computer does not keep up |
| Touch, keyboard, Back | data channel into `PhoneOS.post`; moves carry the time of the real phone, and for each picture the game works out where the finger was then |
| Incoming calls, state | data channel |
| Pictures and sound: how they are set up | a second connection, agreed on over the first one, which was checked |
| Real microphone and camera | tracks into the hidden page, which puts them into the call in place of the PC's |
| The friend's voice | track to the app; the PC is silent for that call, against echo |

## Real FaceTime
In a call, the app offers the camera: My player (as now) or Real camera, front or back. A video call that is made or answered on the real phone starts with
its microphone and camera; one that is made at the PC starts with My player. A sign stands there while the camera is on, and
the player's own corner of the call shows what it sees. The friend needs no app.

The friend's voice is made louder by itself, with a limiter behind it, and the app turns the phone's call volume up while a call
lasts: phones play calls much more quietly than music. There is nothing to set. The same is done in the game.

The buttons of a call (microphone, camera, flip, hang up) stand below the picture, never on it.

## Calls from the app
Asked for on 2026-12-26: calling friends from the app while the game is closed, and the same day also while it is open. Calls
only, no chats.

- Off until it is switched on in the game (Settings > Real Phone > Calls from the App). Then the app gets, over the paired
  connection, a copy of the phone's own key, the contacts and the network settings. To friends it is the same phone: they
  need nothing new. The proof of the Minecraft account stays in the game, or a phone that was removed could go on with it.
- The app always makes its calls by itself, whether the game is open or not. Only one can be online under the phone's name, so an
  open game lends it to the app for the call (`line`) and takes it back about 4 s after the app is gone. If the app is not
  linked with the game, it knocks: a request signed with the paired key, good for 25 s. The game does not lend it during a call of
  its own.
- Where it is allowed, there is a button to call beside the game on the first page and over the phone's screen.
- The list of friends says who is online. While the game is linked, the app asks for it every 5 s (`friends`) and the game answers when
  something changed (`there`). While the app has the line itself, it connects to one friend after the other and sees who
  answers, again after 30 s. That needs OSS Phone 0.9.0 in the game; with an older one the list shows it only in the second case.
- A call the game is in can be ended from the app too (`hangup`).
- Only friends can call it, and only while the app is open. Everybody else gets no connection at all. Messages that arrive are not acknowledged, so they still
  reach the game later.
- A phone that is removed, or the switch turned off, makes a new key, signed by the old one. Friends take it over the next
  time they are linked with the game; until then a lost phone could still call them.
- There is no server in between here, except a TURN server of the player's own: OSS Link serves players who are in the game.
- `remote/web/comms.js` is the file of OSS Phone, unchanged: copy it again when it changes there.

## The real phone's screen in the game
Asked for on 2026-12-31: the other way round, only the screen and control of it. Android only; nothing else of the phone goes over.

- The owner starts it in the app (`Show my screen in the game`) and Android asks each time. A notification with Stop stays
  meanwhile. It ends with Stop, when the game is left or removes the phone, and 90 s after the line is gone.
- `ShareService` films (MediaProjection, VP8 by MediaCodec, longer side up to 1280) and hands each picture to the page, which
  sends it over a data channel of its own (`mine`, in the same parts as `screen`). Nothing is filmed unless the page in the
  game is open (`watch`). If the way is full, pictures are left out until the next whole one, and the bit rate goes down.
- `HandService` is an accessibility service, off until the owner switches it on in the settings of Android. It touches by
  `dispatchGesture`, presses Back, Home and Recents, and writes into the focused field (Android 13: as a keyboard does). It asks
  for no events and does nothing unless the screen is shared. For an app that did not come from a store Android 13 and later
  first want "Allow restricted settings" on its info page.
- Messages: the game says `can` (it knows this), `watch`, `whole` (a whole picture, please), `hand` (d, m, u, w, key, text); the app
  says `share` (on, and whether touches are allowed), `see` (whether anybody looks at the game's screen there), `write` (a text field
  is open). An older app or game ignores them.
- Whoever takes over the PC can control the phone while it is shared. Protected apps (banks) stay black.
- Status: both halves were joined in a browser with real video; the Android part compiles and was never run on a phone.

## Approaches
1. Send the picture of the screen (chosen): every app of the phone works at once and looks the same.
2. Rebuild each app natively: smoothest, but everything has to be made twice.

For the app itself: a small Android shell around a WebView page (chosen; the browser part brings WebRTC and shares code with
the mod), or fully native with a WebRTC library (larger, better in the background; possible later).

## Steps, each to be tried on a real phone
1. Pairing, screen and touch over Wi-Fi and internet.
2. Keyboard, Back, turning the screen, reconnecting.
3. Microphone and the friend's voice.
4. Real camera in video calls.
5. Later: ringing while the app is closed, sound of apps, games that hold the mouse.

## Open risks, to be measured on a real phone
Delay and sharpness over Wi-Fi and mobile networks; heat and battery; whether WebView's echo cancelling is good enough on
loudspeaker; two videos encoded on the PC at once during a call.

## Not there
Sound of the phone's apps (music, videos) stays on the PC. The app does not ring while it is closed. Games that hold the
mouse, and turning the camera's view by dragging, only work on the PC.
