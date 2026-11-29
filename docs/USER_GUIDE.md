# User guide: getting a config on and off your WS500

WS500 Util edits config files. It never connects to the regulator itself. To get a config
off the regulator, or onto it, you use one of two helpers:

- **PuTTY** (or a terminal app) over a USB cable. Works with **every** WS500, from a PC, a
  Mac or an Android phone.
- **The Wakespeed app** on your phone. Works over Bluetooth with a **WS500 Pro**, or over a
  USB OTG cable from an Android phone with any WS500.

WS500 Util gives you the exact steps for both. In the desktop app they are under the
**Import**, **Send** and **Help** menus. In the browser version
([ws500.nfbr.net](https://ws500.nfbr.net)) they are the **Import**, **Send** and **Help**
buttons at the top.

## Which way should I use?

| I have | On a PC / Mac | On an Android phone | On an iPhone / iPad |
|---|---|---|---|
| **WS500 (Standard)** | PuTTY | Terminal app, or the Wakespeed app with a USB OTG cable | Not possible: iPhones can't talk to a regulator over USB. Edit the file on the iPhone, then send it from a PC or Android phone. |
| **WS500 Pro** | PuTTY | Terminal app, or the Wakespeed app (Bluetooth or USB) | The Wakespeed app over Bluetooth |

---

## 1. Read the config off your regulator (PuTTY)

You'll get a config file of what the regulator holds now. Nothing on the regulator changes.

1. Plug a USB cable into the regulator's USB port (under the lid) and into your computer.
   The engine can be off: USB powers the regulator's electronics.
2. In WS500 Util open **Help > How to read the config** (browser: **Help > How to read a
   regulator**). Follow it to set up PuTTY with logging switched on.
3. In PuTTY type these three lines, pressing Enter after each and waiting for the reply:
   ```
   $RAS:@
   $RCP:7@
   $RCP:8@
   ```
4. Close PuTTY. You now have a `.log` file.
5. In WS500 Util choose **Import > Regulator readout** and pick that `.log` file.
6. Read the import report (see section 5), then click **Open in editor**.
7. Save it: **File > Save as** (browser: **Save** / **Download**).

On Android use a serial terminal app (for example "Serial USB Terminal") and a USB OTG
adapter instead of PuTTY. Turn on its logging, then follow the same steps.

## 2. Send a config to your regulator (PuTTY)

This **changes** the regulator. Read the config off it first (section 1) so you can go back.

1. Open the config file in WS500 Util and check it.
2. Choose **Send > Instructions for PuTTY** (browser: **Send > PuTTY instructions**).
3. Read the warnings at the top of the instructions. A **[STOP]** warning means don't send
   until you've fixed it (for example a file that would lock the regulator).
4. Click **Copy lines**, or keep the instructions open next to PuTTY.
5. In PuTTY paste **one line at a time** (right-click in the PuTTY window pastes), press
   Enter, and wait for `AOK;` before the next line.
   - `NAK;` means the line was rejected: **stop**, and don't send the restart line.
   - No reply after a few seconds: **stop** and check the cable and port.
6. When every line got `AOK;`, send `$RBT:@`. The regulator restarts and uses the new settings.
7. Read the config back (section 1) and compare it with your file.

## 3. Bring a config over from the Wakespeed app

1. In the app, open the configuration. To capture what a regulator holds right now, connect
   to it first and use the three-dots menu > **Copy Device**.
2. Use the app's share option to send the configuration to yourself (email, messages,
   cloud drive). It arrives as a `.json` file.
3. In WS500 Util choose **Import > Wakespeed app file** and pick the `.json` file.
4. Read the import report, click **Open in editor**, and save.

The device password in the app file is **not** copied into the config.

## 4. Send a config through the Wakespeed app (experimental)

Use this for a WS500 Pro from an iPhone, or whenever you'd rather let the app do the sending.

1. Open the config in WS500 Util.
2. Choose **Send > Export Wakespeed app file** (browser: **Send > Wakespeed app file**).
   If you imported the config from an app file, that file is used as the starting point.
   Otherwise you can pick an app file to start from, or make a new one.
3. Save the `.json` file and share it to your phone.
4. Open it in the Wakespeed app. **Check every value in the app** against WS500 Util. This
   route has not yet been checked against a file made by the app.
5. Send it from the app: Bluetooth for a WS500 Pro, or USB OTG from Android.
6. Read the config back and compare.

## 5. The import report

Every import shows a report before the config opens:

- **[STOP]** - some values were **not used**, for example because a line in the log didn't
  have the layout WS500 Util expects. Those settings are missing or at their defaults. Don't
  send the result until you've checked them.
- **[Check]** - look at this before you send the config anywhere (a value filled with a
  default, a value out of range, something that may not mean what it seems).
- **[Note]** - for information.

Below that, **Where each value came from** lists every setting, its value, and the line of
the log (or the key in the app file) it was read from.

Some safety rules always apply:

- The password is never imported. The config's password slot stays empty, which leaves the
  regulator's password unchanged when you send the file.
- If the log has nothing for a whole command (for example you only typed `$RCP:8@`), that
  command is **left out**, not filled with defaults. Sending defaults would reset those
  settings.
- Charge profiles 1-6 are factory profiles and are never imported. Only 7 and 8 can be changed.

## Questions

**The Import button does nothing in my browser.** Reload the page with **Ctrl+F5**
(Mac: Cmd+Shift+R). A browser that kept an older copy of the site can show the new buttons
with the old code behind them.

**PuTTY shows nothing.** See the troubleshooting table in [PUTTY_GUIDE.md](PUTTY_GUIDE.md).

**Can I do this from my iPhone?** Only with a WS500 Pro and the Wakespeed app (Bluetooth).
iPhones can power a regulator over USB but can't exchange data with it.

**Is my file uploaded anywhere?** No. Both the desktop app and the browser version work on
your own device only.

**Where is the background?** [README.md](README.md) indexes the reference pages: the
regulator, the file format, the readout, the Wakespeed app, and every connection option.
