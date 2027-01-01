# Design system

## Direction: shared axis

The sky view stands directly on the light curve, and both use one horizontal
time axis. A learner changes the radius of planet B and sees the planet, the dip
under it and the number on one screen. Everything else is quiet so that these
three things stay readable.

Two rules follow from this:

- **Hue means data.** The interface is neutral. Amber is starlight, blue is
  model A, magenta is model B, and red is an error. Nothing else has a hue.
- **No colour works alone.** A is dashed and B is solid, evidence kinds have a
  word and a shape, and an error has a sentence.

## Colour

`design/palette.json` is the only place where a colour is written down.
`pnpm design:build` generates the Browser stylesheet, the canvas palette and the
Apple colour sets from it. `pnpm design:check`, part of `ci:lint`, fails when a
generated file differs or a pair falls below its contrast limit.

| Role                 | Dark (default)                  | Projector                       | Use                                      |
| -------------------- | ------------------------------- | ------------------------------- | ---------------------------------------- |
| Ground, raised, well | `#1c1d1f`, `#292b2e`, `#121314` | `#ffffff`, `#eff0f1`, `#ffffff` | Page; default buttons; fields and code   |
| Ink, ink 2, ink 3    | `#f4f5f6`, `#c6c9cd`, `#a5a9af` | `#111214`, `#33363a`, `#54585e` | Text; supporting text; labels and units  |
| Line, strong, field  | `#3b3e42`, `#686c72`, `#8b8f96` | `#d3d5d8`, `#85898f`, `#6b6f75` | Regions; plot frame; field borders       |
| Model A              | `#2f9bff`                       | `#0062b1`                       | The accepted model, dashed when compared |
| Model B              | `#ff4f9a`                       | `#b8005c`                       | The learner's change, solid              |
| Starlight            | `#ffb81c`                       | `#ffb81c` on the sky            | Star disc and brand mark                 |
| Fault                | white on `#b3261e`              | white on `#b3261e`              | Errors only                              |
| Sky                  | `#000000`                       | `#000000`                       | The sky view, black in both themes       |

Ink reaches 7:1 on every surface, ink 3 and the model colours 4.5:1 on the
ground, and field borders 3:1.

The projector theme is for bright rooms: light ground, larger text and larger
controls. The Browser keeps it in the address only (`?view=projector`), so a
teacher can share the link and nothing is written to browser storage. The Apple
apps keep it as a setting on the device.

## Type

- **Atkinson Hyperlegible Next** sets the whole interface, with tabular figures.
  It was made for legibility, which suits small screens and projectors.
- **STIX Two Text** sets equations and variables only.
- **Atkinson Hyperlegible Mono** sets code, JSON and hashes only.

All three are subset, variable WOFF2 files under
`apps/browser/src/presentation/styles/fonts/`, served from the app's own origin
under the SIL Open Font License. Sizes are 12, 13, 14, 15, 17, 20 and 24 px, and
15 to 29 px in the projector theme. Canvas labels grow with the theme too.

There are no tracked capitals, no small labels above headings and no numbering
of figures. Only the three lesson phases are numbered, because they are a
sequence. A title says what the screen shows, for example "Planet size and
transit depth".

## Shape and space

Space follows a 4 px base: 4, 8, 12, 16, 24, 32, 48. Regions are separated by
space and one line, not by panels. Buttons, fields and notes have a 4 px radius.
There are no shadows, gradients or entrance animations.

## Brand

The O of the wordmark is a star disc, and its off-centre counter is the planet.
That O alone is the logo. The other letters are outlines of Atkinson
Hyperlegible Next. Files are in `apps/browser/public/brand/`:

| File                                   | Use                                     |
| -------------------------------------- | --------------------------------------- |
| `otherlight-mark.svg`                  | Logo, amber, on dark or light           |
| `otherlight-wordmark.svg`              | Wordmark on dark grounds                |
| `otherlight-*-black.svg`, `-white.svg` | One colour, for light grounds and print |
| `social-preview.png`                   | Link preview, 1280 × 640                |

The favicon, the touch icon and the app icons use the same mark.

## The shared axis

`render/sky/timeAlignment.ts` in the Browser and `SkyAlignment` in the Apple apps
follow one rule:

- **Window.** The plot reaches at least 1.3 transit durations and two star
  diameters of travel to each side of mid-transit, and contains the moon's
  contacts. The star is then at most a quarter as wide as the plot. A binary
  shows one orbit, starting 0.15 orbits before mid-eclipse.
- **View.** The sky view is turned until the planet moves to the right, and
  scaled until one second on the plot is the distance the planet covers in it.
  This changes the drawing only, never the model.
- **Limit.** Between first and last contact, the planet may be off its time by at
  most 1 % of the plot width. Above that, or with manual zoom, without a transit,
  for a binary, or at a time outside the window, the sky view keeps its own scale
  and one sentence below the figures says why.

The current time and the first and last contact are lines through both figures.
Time counts in hours from mid-transit, or in days for a whole orbit.

## Behaviour

- **Simulation** opens on a computed comparison of A and B at mid-transit. B
  starts at half the radius of A, which blocks a quarter of the light. This
  first comparison is display only: a lesson report never lists a comparison the
  learner did not make. A model that takes too long waits for Compare.
- **B follows its slider** while it moves. Slow models update on release.
- **Playback** in Simulation stops at the end of the window. The time slider
  under the curve moves the planet and the time line without computing a curve.
- **Guided Labs** show the curve, its axis range, the event names and the CSV
  only up to the current time, because the rest would give away the answer. A
  comparison the learner asks for is shown whole. In a lab, moving B changes the
  numbers, and Compare computes the curve.
- **Warnings** appear once, as a sentence that begins with "Model limit". The
  technical text is behind a disclosure.

## Components

- **Evidence line.** Open circle "Education preview", dashed circle "Fixture
  replay", filled circle "Scientific run".
- **Buttons.** The primary button is ink on the ground, one per region. Default
  buttons have an outline. Quiet actions are underlined text.
- **Navigation.** The current profile and workspace have a thick underline. The
  phases are one segmented control.
- **Fields.** Native controls on the well ground with a 3:1 border. A read-only
  field has no box. An invalid field keeps its text, gets a fault border and
  says what is wrong.
- **Notes.** Model limits and replay boundaries have a border and begin with a
  word. They have no colour.
- **Focus.** A two-tone ring that shows on every ground and on the sky.
- **Figures.** Every canvas has a text summary. Labels on the sky have a dark
  edge and do not cover each other.
- **Field guide.** Six expandable rows with the relation, a short explanation
  that names its assumptions, and what to try. The Browser copy is in
  `observatory/templates/fieldGuide.ts`.

## Layout

On wide screens the two figures, the time slider and playback share one column.
Their height follows the window, so that the figures, B and the depths fit on the
first screen from 1024 × 768 upwards. A 360 px column beside them holds A and B
or, in Guided Labs, the lesson.

At 900 px and below the page is one column: figures, playback, B and the depths
first, then the lesson and the tools. Coarse pointers get 44 px targets. Forced
colours, reduced motion and reflow at 320 px are supported.

## Content

Use short, literal labels and plain sentences. Name contract versions, model
limits, unavailable capabilities and provenance where they affect how a result
is read. Never call an Education output or a fixture replay a scientific run.

## Apple apps

The iPhone, iPad and Mac apps use the same roles, evidence marks, stage and
sentences with native navigation, controls and Dynamic Type. A pixel match with
the Browser is not a goal.

- `apps/apple/App/Views/DesignSystem.swift` holds the roles (`Theme`), the
  evidence line, titles, sections, fields and the two button styles.
- The generated colour sets are in `App/Assets.xcassets/Palette/`: the dark value
  is the default, the light value is the projector theme.
- The system face sets the interface; New York sets equations.
- Sky and curve are one stacked stage in every size, with a time slider and jumps
  to ingress, mid-transit and egress. Guided Labs show the same stage above the
  prompts, on the Mac too.
- Simulation can compare the planet radius: A dashed and B solid, in the curve
  and as outlines on the sky. It is off at first and is not saved. Guided Labs and
  the binary lab have no comparison, and a single curve is a solid line in the
  colour of model A.
