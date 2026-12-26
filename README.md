# OSS Link

Helpers around [OSS Phone](https://github.com/ltxq/OSS-Phone), the smartphone mod for Minecraft. **Early version.**

## Server

With OSS Link on a server, the phones of its players reach each other **through the server** instead of peer to peer:

- messages, pictures and voice messages in chats
- adding friends, Air's list of who is close by, and the phone others see in your hand
- games with friends

Players need not see each other's IP address for these, and no outside signaling server is needed. The phones encrypt
messages, pictures and games for each other: the server hands them on and can't read them (Air's short notes are only
signed; see [PROTOCOL.md](PROTOCOL.md)).

**Calls** go peer to peer, and through the server only if its owner allows that (`calls-port`, off at first) and the two
can't reach each other directly. They are encrypted, too. Files sent with Air always go peer to peer. So does everything
between players who are not on the same server, or on a server without OSS Link.

### Two files

| File | For | Versions |
|---|---|---|
| `OSSLink-<version>-plugin.jar` → `plugins/` | Spigot, Paper | made for 1.8 and newer |
| `OSSLink-<version>-fabric.jar` → `mods/` | Fabric servers (with Fabric API), or your own game when you open your world to friends | made for 1.16.5 and newer |

Players need OSS Phone 0.7.5 or newer, and the game version it runs on. Calls through the server need a newer one than
0.7.5.

Settings: how much each player may send, 256 KB a second unless changed (`plugins/OSSLink/config.yml` or
`config/osslink.properties`). The plugin has the permission `osslink.use`, which everybody has unless you take it away.
Vanished players are not found.

`calls-port` lets the server carry calls and the app below: `-1` uses the number of the game's own port, but UDP, which many
hosts have open already; any other number is a port (UDP) of its own. Behind a proxy (BungeeCord, Velocity), or if you join
your own server by its address at home, set `calls-address` to the address others use. A video call takes some 300 KB a
second. The server passes nothing into its own network, but to any address outside, as such servers do: on a server without
account checks anybody who can join may use it.

### Is it working?

`/osslink`, in the console or in the game, says so:

    OSS Link 0.1.0: working (running for 2 h 5 min)
    Phones: 4 connected. 6 of 12 players have a phone that knows OSS Link
      not connected: 1 without the permission osslink.use
      not connected: 1 asleep until it is needed, or switched off
    Can be used now: yes, by 4 phones
    Passed on: 230 messages, 1200 KB, the last one 5 s ago. Dropped for sending too much: 0
    Calls: carried on port 25565 (UDP), 2 open, 5400 KB. Dropped for sending too much: 0
    Errors: 0

It is for operators (plugin: permission `osslink.status`); in a world opened to friends everybody may use it. It shows
numbers only, no names and nothing of what is written. A phone too old for OSS Link can't be told from none.

### What was tested

- **Two games of Minecraft 26.3**, one of them open to others with OSS Link, and no signaling server at all: finding each
  other in Air, becoming friends, messages, a picture, six shots of pool with the same table on both phones, tennis, and
  leaving. All of it went through the game's server.
- The mod starts on Fabric servers 1.20.1, 1.21.11, 26.2 and 26.3 and picks the right part (up to the question about
  Minecraft's licence; no world was opened there).
- `/osslink`: in those two games (one phone, two, one again), and on the server files of 1.20.1 and 1.21.11 without a world.
- The relay alone, with lost, changed, repeated and nonsense messages, and with a server that puts itself in between.

- Calls through the server: its TURN part alone (also against going into the server's own network), with a real Chrome on
  both ends, and in a game of 26.3 with the app's page, where nothing else was allowed. All on one computer.

**Not tested:** the plugin on a real Spigot or Paper server, every other version in the table, and more than two players.
A message waits for the server's next tick, so a fast game like tennis answers up to about a twentieth of a second later
on each way than over a good direct link.

## Remote

An app for Android that shows the phone in the game on a real one and controls it, at home and outside. In a call you can
talk on the real phone and use its real camera. If the player allows it, the app also calls their friends by itself, with
the game open or closed (calls only, and the app has to be open to be called). Needs OSS Phone 0.8.0 and
Android 8 or newer. **New:** it was used on one real phone so far, its latest changes only in a browser. Keep it in front
during a call: Android silences the microphone of an app that is not. How it works: [docs/remote-design.md](docs/remote-design.md).

**iPhone and iPad (new, not yet tried on one):** there is no app to install. Open <https://ltxq.github.io/OSS-Link/> in
Safari, tap Share, then *Add to Home Screen*, and pair from the icon there. It needs iOS 17 or newer for calls from the
app. Keep it on the screen: iOS stops a page that is not. The site is the `remote/web` folder, on the `gh-pages` branch
(`git subtree push --prefix remote/web origin gh-pages`).

`remote/web` is the app's page, `remote/android` the shell around it. `sh remote/android/build.sh` makes the APK with a JDK
and the Android SDK (build-tools and one platform). Without `KEYSTORE` and `KEYPASS` it is signed with a key for tests and
named so: a release can't be installed over that one. The page uses [PeerJS](https://github.com/peers/peerjs) (MIT) and
[jsQR](https://github.com/cozmo/jsQR) (Apache-2.0).

## Building

`sh build.sh` makes the plugin with nothing but a JDK (21 or newer) and tests the relay. `sh build.sh all` makes the mod
too; its Gradle fetches Minecraft and Fabric, and needs JDK 25. `server/plugin/api` and `server/mod/mc1_16/api` hold the
few classes of Bukkit, Minecraft and Fabric that are used, without content: for compiling only, never in the files.

## Licence

[MPL-2.0](LICENSE), as OSS Phone.
