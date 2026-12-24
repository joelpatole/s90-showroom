# Volvo S90 Showroom

An interactive 3D Volvo S90 that runs in the browser, built with [three.js](https://threejs.org). Walk around the car, open it up, sit inside, start the engine and switch on the lights.

**Live site: [s90-showroom.vercel.app](https://s90-showroom.vercel.app)**

![The S90 in the studio with all controls showing](docs/front.jpg)

| Everything open | Driver's seat | Engine bay |
| --- | --- | --- |
| ![Red S90 with its doors, boot and bonnet open](docs/open.jpg) | ![View from the driver's seat with the displays on](docs/driver.jpg) | ![Engine bay with the bonnet up](docs/engine.jpg) |

## Features

- **Explore:** orbit and zoom around the car, jump to ten set viewpoints, or look around and move inside the cabin.
- **Open and close:** four doors, four windows, bonnet, boot and sunroof. Click the part on the car or use the plan view.
- **Lights:** running lights, low and high beam, fog, cabin, reverse, indicators, hazards and brake lights.
- **Engine and driving:** start and stop, live gauges, exhaust, accelerate, brake, steering, wipers, horn and a rolling road.
- **Appearance:** eight paint colours and four upholstery colours.
- **Settings:** studio, daylight, dusk and night, each with its own lighting.
- **Rendering:** floor reflections, metallic paint, baked ambient occlusion, shadows and bloom. The resolution adapts to keep the frame rate up.
- **Phones:** a separate layout for small screens.

## Controls

Drag to look around and scroll to zoom. Everything is also available from the on-screen controls.

| Key | Action |
| --- | --- |
| `1` `2` `3` `4` | Front left, front right, rear left, rear right door |
| `B` | Boot |
| `H` | Bonnet |
| `R` | Sunroof |
| `E` | Start or stop the engine |
| `G` | Drive |
| `L` | Step through the headlight settings |
| `C` | Cabin light |
| `X` | Hazard lights |
| `W` `A` `S` `D` | Move inside the cabin |
| `Esc` | Bring back hidden controls |

## Run it locally

Needs [Node.js](https://nodejs.org) 20 or later.

```sh
npm install
npm run dev
```

Then open <http://localhost:5190>. `npm run build` writes the finished static site to `dist/`.

## Deploy

Vercel publishes the site automatically. Every push to `main` goes live, and other branches get a preview link. The build and caching settings are in [vercel.json](vercel.json).

## Project structure

| Path | Purpose |
| --- | --- |
| `src/main.js` | Start-up and the frame loop |
| `src/car.js` | Hinges, windows, lamps, engine, steering, wipers |
| `src/materials.js` | Paint, glass and upholstery |
| `src/stage.js` | Settings, reflections and post-processing |
| `src/cameras.js` | Viewpoints, free look, clicking on parts |
| `src/ui.js`, `src/style.css` | On-screen controls |
| `src/audio.js` | Synthesised engine and switch sounds |
| `src/screens.js` | Dashboard displays |
| `public/` | The optimised model and textures |
| `tools/` | Scripts that prepare the model and textures |

## Rebuilding the model

The original 98 MB FBX is not in this repository. The site uses an optimised 10 MB version, which you only need to rebuild if the source files change:

```sh
node --max-old-space-size=7000 tools/convert-model.mjs "<path>/Volvo S90.fbx"
node tools/convert-textures.mjs "<path>/textures"
```

`convert-model` splits the car into moving parts, simplifies it, adds the parts in `tools/extras.mjs` and bakes ambient occlusion. Set `AO_RAYS=10` for a quick preview.

## Notes

- The source model had no engine bay or boot interior. Both were made for this project and are not exact Volvo parts.
- The sounds are generated in code, not recorded from a real car.
- The mirrors reflect the surroundings but not the car itself.

## Credits

Built with [three.js](https://threejs.org) and [Vite](https://vite.dev), set in [Hanken Grotesk](https://fonts.google.com/specimen/Hanken+Grotesk).

This is a personal, non-commercial project. It is not affiliated with or endorsed by Volvo Cars, and the Volvo name and logo belong to their owners. The car model and its textures come from a third party and remain under their original licence.
