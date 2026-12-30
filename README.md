# HorizonMFD™

Turn a phone or tablet into a live cockpit panel for Star Citizen.

HorizonMFD is a Windows tray app that reads the game's local telemetry stream and its log, and shows
them on layouts you design: lamps, gauges, readouts and buttons that press keys or trigger game actions. Open
a layout on any phone, tablet or browser on your network. The same data is also available as JSON over
plain HTTP for your own tools.

> [!CAUTION]
> Not officially endorsed or approved by CIG. Considered a third-party tool: use at your own
> discretion. The telemetry service and the log are undocumented and build-specific, so they may change
> or break with any patch. See the [notice](#made-by-the-community) below.

## Install

1. Download `HorizonMFD-win-Setup.exe` from the
   [latest release](https://github.com/palatinus-sb/HorizonMFD/releases/latest) and run it.
   It installs per user, without admin rights. The installer isn't code-signed yet, so Windows
   SmartScreen asks for confirmation (*More info → Run anyway*). A portable zip is published next to it.
2. HorizonMFD starts in the system tray and updates itself. The tray icon is **green** while
   telemetry arrives, **amber** while it waits for the game, and **red** when something needs attention.

Some antivirus programs run a new, unsigned installer in isolation first. It can then show *Something Went
Wrong*, even though nothing is broken. Wait about a minute: once the check is done, the installer may start
again by itself. If it doesn't, run it again.

Updates follow the latest release. To try new versions early, choose the latest pre-release on the
settings page (tray → *Settings…* → *Updates*). You can go back the same way.

## Uninstall

Exit HorizonMFD from the tray menu, then uninstall it from Windows *Settings → Apps → Installed apps*. It asks
whether to also remove the firewall rule, the game setup and your app data (layouts, images, settings, paired
devices and logs). Nothing is ticked at first, so you can keep everything for a later install. Backups in
`Documents\HorizonMFD\backups` are never deleted.

For the portable version, turn off *Start with Windows* in the tray menu, exit the app and delete its folder.
Your app data stays in `%APPDATA%\HorizonMFD` until you delete that too. To undo the game setup, use *Disable
telemetry* on the setup page before you exit.

## Game setup

The game only sends telemetry, and only takes game actions from buttons, once that is enabled. The
app's **setup page** opens each time you start the app until setup is done. You can also open it from
the tray icon while something needs attention, or at http://127.0.0.1:29100/setup. It checks each step
and fixes what it can with one click after you confirm. *Disable telemetry* on the same page undoes it.

To do it by hand:

1. Set a Windows user environment variable so the game starts its gRPC server:
   ```powershell
   [Environment]::SetEnvironmentVariable('GRPC_CLIENT_SERVER_ENABLED', 'true', 'User')
   ```
2. Fully quit the RSI Launcher (including the tray icon) and start it again so it picks up the variable.
3. Add the telemetry cvars to the channel's `user.cfg` (e.g. `…\StarCitizen\LIVE\user.cfg`):
   ```
   grpc.client.server.port = 2942
   server.game.telemetry.enabled = 1
   server.game.telemetry.trigger.actions.enabled = 1
   ```
   The last line lets buttons trigger game actions. Set it to `0` if you only want telemetry and key presses.
   PTU and the other test channels use port `50051`.
4. Launch the game. `Game.log` should contain
   `Service 'sc.game.telemetry.v1.GameTelemetryService' registered`.
   Frames start flowing once you've spawned, either in the Persistent Universe or in an
   Arena Commander match.

## Getting started

1. **Pair a device.** Choose *Pair a device…* in the tray menu, then scan the QR code with your
   phone or tablet (or open the address shown and enter the 6-digit code). Both must be on the same
   network. Windows only lets devices in on networks set to *Private* unless you've allowed HorizonMFD
   on Public networks too; the page offers to add the firewall rule for Private networks if needed.
2. **Open a layout.** On the device, open `/view` and pick a layout. Sample cockpits are added on
   first run. *Add to Home Screen* makes it a full-screen app.
3. **Make your own.** Choose *Open editor* in the tray menu, then start with an empty layout or
   *Add a sample*. Add widgets from the palette, set what they show and what a button does, and save;
   open viewers update straight away. Buttons come ready-made for many functions (landing gear, lights,
   power, …), with their in-game state already set.

Your loadout, injuries, activity and the contracts you don't track aren't in the telemetry: HorizonMFD
reads them from the game's log. Injuries and some of the activity only show with the game in English.

A button can press a key or trigger a **game action**. Game actions go straight to the game, so they
need no keybind, but the game only offers some functions that way: firing, targeting and steering
still need keys. Buttons that can't be undone (eject, self-destruct, jettison cargo) ask you to hold
them or tap twice.

Keys only reach Star Citizen while it is the focused window, unless you turn that check off in the
settings. If the game runs as administrator, run HorizonMFD as administrator too. Keys that act on
Windows itself (the Windows keys, power, sleep and Ctrl+Esc) are blocked unless you turn off
*Block system keys* there.

Only pair devices on a network you trust, such as your home network: the connection between your
devices and the PC isn't encrypted. To keep HorizonMFD off the network entirely, untick *Phones and
tablets on this network can connect* in the settings.

## Made by the Community

> [!IMPORTANT]
> This is an unofficial Star Citizen fan project, not affiliated with the Cloud Imperium group of
> companies. All content in this repository not authored by its host or users are property of their
> respective owners. Star Citizen®, Roberts Space Industries® and Cloud Imperium® are registered
> trademarks of Cloud Imperium Rights LLC.

- HorizonMFD uses the telemetry service the game itself offers on your PC, to read its data and, for
  the buttons you set up that way, to trigger the actions it allows. It presses keys with Windows'
  standard `SendInput`, like Stream Deck and similar tools. It also reads `Game.log`, the text file the
  game writes in its folder, and item names from a language file if you have one there. It only shows
  what concerns you, never the names of other players. It does not modify or inject anything into the
  game.
- Use is subject to the [RSI Terms of Service](https://robertsspaceindustries.com/en/tos). Third-party
  tools are used at your own discretion.

## License

HorizonMFD is © 2026 ThePalatinus ([@ThePalatinus](https://github.com/palatinus-sb/HorizonMFD)), free
software under the [GNU GPL v3](LICENSE) with [additional terms](NOTICE). Forks and modified
versions must:

- stay open source under the same license, and include both `LICENSE` and `NOTICE`;
- show *"Based on HorizonMFD by @ThePalatinus"*, linking here, in their user interface (on the home
  screen, or an About screen reachable from it), as readable text that isn't hidden or faded out;
- be marked as modified and use a name other than HorizonMFD.

The license doesn't cover the HorizonMFD™ name and logo: see [how you can use them](TRADEMARKS.md).

The game's `.proto` files in `proto/` belong to Cloud Imperium and are not covered by this license.
