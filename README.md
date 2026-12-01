# Watchface Studio

Design your own watchfaces for the **W11 Pro** smartwatch (Mactive app) and send them straight from the browser
over Bluetooth. No vendor app, no store.

**Open the editor:** https://fredericobreno.github.io/w11-watchface/ (Chrome or Edge on desktop)

![Watchface Studio editor](docs/images/editor.png)

The watch's upload protocol and watchface file format were reverse-engineered for this project;
see [docs/PROTOCOL.md](docs/PROTOCOL.md).

## Features

- Editor with the real 410 x 480 screen, live preview, grid with snapping, alignment, groups, layers and colors.
- Text with parameters: `{hour}:{minute}`, `{weekday} {day}`, `{heart_rate} bpm`, `{spo2}%`, `{steps}`, …
- Shapes, images, analog hands, ready-made templates.
- Generates the watch's `BCSDIAL` file in the browser and uploads it with Web Bluetooth.

| Parameter | Value | Tested on the watch |
| --- | --- | --- |
| `{hour}` `{minute}` | time | yes |
| `{heart_rate}` | last heart rate measurement | yes |
| `{spo2}` | last SpO2 measurement | yes |
| `{second}` `{day}` `{month}` `{month_num}` `{year}` `{date}` `{weekday}` `{ampm}` | date and time | from store dials (β) |
| `{steps}` `{calories}` `{distance}` `{distance_unit}` `{battery_level}` `{temperature}` | activity, battery, weather | from store dials (β) |

## Sending a watchface

1. Close the Mactive app on your phone: the watch only accepts one Bluetooth connection.
2. Open the editor in Chrome or Edge (Web Bluetooth), design your face.
3. Click **Send to watch** and pick `Watch 11Pro`. On macOS, allow Bluetooth for the browser if asked.

Uploading replaces the custom watchface slot; you can always reinstall any face from the Mactive app.

## Command-line tools (Node 20+)

```bash
npm install
npm run app:dev                        # editor at http://localhost:5173
npm run ble:inspect -- --find          # find the watch's Bluetooth id
npm run ble:push -- face.bin --id <id> # upload a .bin downloaded from the editor
npm run dial:inspect -- face.bin       # print a dial's tables and export its images as PNG
npm run dial:make-probe -- 2           # probe dial that shows what each data code returns
npm run logcat:capture -- <label>      # capture the Mactive app's BLE log over adb
```

On macOS, run the BLE commands from a terminal that has Bluetooth permission (for example the VS Code terminal);
Terminal.app and Warp are killed by the system when they touch Bluetooth.

| Folder | Content |
| --- | --- |
| `app/` | the web editor (Vite, plain JS) |
| `dial/` | `BCSDIAL` reader/encoder and dial generators |
| `sender/` | BLE protocol and the Node uploader |
| `tools/` | adb helpers used to capture the app's traffic |

## Disclaimer

Unofficial project, not affiliated with the watch or app vendors. No vendor code, assets or watchfaces are included.
Use at your own risk.

## License

[MIT](LICENSE)
