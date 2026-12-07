# Mounting Hardware Design Spec

For the SecureAgentBase makerspace identity (DESIGN.md). These are the
visual assets another designer/AI should produce as SVG or PNG — NOT
CSS-drawn shapes. The current CSS implementation is a placeholder that
doesn't convey the material quality.

## Context

The site is a makerspace on graph paper (warm #FAF9F6 paper, fine
#B4C3D2 lines, 24px grid). Every element on the page is physically
mounted to this surface. The hardware is semantic — it tells you what
the element IS in the workshop.

**Style:** warm, utilitarian, honest. Not steampunk, not industrial
chic. Think: a well-maintained community workshop where everything
works and nothing is over-designed.

---

## 1. The Lobby Board (Hero Panel)

### What it is
The frosted-glass directory board hanging in a building lobby — the
first thing you read when you walk in. It's suspended from above by
chains attached to unseen mounting above the top edge of the screen.

### Dimensions
- Width: ~90% of viewport, max 768px
- Height: auto (fits content: headline, subheadline, instruction plaque)
- Corner radius: 4px (sharp enough to feel like glass, not a pill)

### Frosted glass
- Background: rgba(250, 249, 246, 0.82) — warm paper showing through
- Backdrop-filter: blur(6px)
- Border: 1px solid rgba(200, 212, 224, 0.8) — cool blue edge, like
  glass catching light
- Inner shadow: very subtle, suggesting thickness (no glow)
- The graph paper texture should GHOST through the glass — visible
  but blurred, creating depth without obscuring text

### Chain attachment (2 chains, one left one right, or one centered)
- Chain links: interlocking oval links, metallic warm gray (#78716C)
- Each link: ~10px wide, ~18px tall, 2.5px stroke weight
- Links overlap by ~40% (interlocking, not floating side by side)
- 4-6 links per chain, extending from the top edge of the board upward
  to the top edge of the viewport (or a mounting bracket)
- The chain should look like actual steel: slight highlight on the
  left/top edge of each link, slight shadow on the right/bottom
- Material: brushed steel or warm galvanized metal, NOT chrome, NOT
  black iron
- Optional: a small mounting bracket at the top of each chain (a flat
  steel tab with a screw hole) that fades off-screen

### What the chain SVG/PNG should look like
A vertical chain of 4-6 interlocking oval links, metallic warm gray.
Each link has:
- An oval outline (not a circle — elongated vertically)
- A highlight on the upper-left inner edge (suggesting light source)
- A subtle shadow on the lower-right inner edge
- Links that visibly overlap the one above (interlocked, not touching)
- Rendered at 2x for retina, displayed at 1x

---

## 2. The Sign Rail (Navigation Bar)

### What it is
The steel strip bolted to the top of the workshop wall. It holds the
labeled tool-bin tags (nav links). It's permanent infrastructure —
part of the building, not a decoration.

### Dimensions
- Height: 56px (14px × 4 = comfortable to read, not towering)
- Full viewport width, fixed position
- Background: #F0EEE8 (the "aged paper" — same family as the page
  paper #FAF9F6 but visibly darker, suggesting a different material
  or more wear)
- Bottom border: 2px solid #C8D4E0 (heavier than card borders — it's
  structural)
- No rounded corners — rails have square edges

### Rail texture
- A subtle horizontal grain or brushed-metal texture, very faint
- NOT a gradient, NOT glassmorphism — this is solid material
- Optional: very subtle inset shadow at the bottom edge, suggesting
  the rail has physical depth (it's a strip mounted ON the wall, so
  it catches light differently than the wall behind it)

### Mounting screws (2 total)
- One at the far left edge, one at the far right edge
- Vertically centered in the rail
- Phillips-head: a circle with a cross (not a slot)
- Size: 14px diameter (larger than card screws — this is structural)
- Metallic warm gray (#A8A29E base with #78716C border)
- Drop shadow: 0 1px 2px rgba(28,25,23,0.15) — suggesting the screw
  head sits slightly proud of the rail surface
- The screws should look INSET into the rail — not floating on top

### Nav link style ("tool-bin tags")
- Text: #57534E (warm gray ink)
- Hover: text color shifts to #0F766E (teal) AND a 2px teal underline
  appears — like flipping a labeled tab up to read it
- Font: 14px, medium weight
- Spacing: 16px between items (sm), 20px (md+)
- No background on the tags — they're labels ON the rail, not buttons
  floating above it

### Auth buttons
- Sign In: solid #0F766E, white text, border-radius: 2px (nearly
  square — this is a workshop, not a SaaS landing page)
- Sign Up: outlined #0F766E, teal text, same border-radius
- Both: 8px vertical padding, 16px horizontal padding
- No shadow, no glow — buttons on a workshop wall are painted labels,
  not floating UI elements

---

## 3. Corner Screws (for code blocks, instruction plaques)

### What they are
Phillips-head screws that attach code blocks and instruction plaques
to the wall. Four per block, one in each corner.

### Specs
- Size: 10px diameter (small enough to not dominate, large enough
  to read as a screw at a glance)
- Shape: circle with a visible Phillips cross (two perpendicular
  lines through the center)
- Material: warm metallic (#A8A29E base, #78716C edge)
- The cross: #57534E, 1.5px stroke, rotated ~38° (not perfectly
  aligned — screws get turned)
- Drop shadow: 0 1px 1px rgba(28,25,23,0.08) — barely there, just
  suggesting the screw head sits slightly proud
- Inner highlight: inset 0 1px 2px rgba(0,0,0,0.10) — suggesting
  the screw head is concave (the Phillips groove catches shadow)
- Placement: 8px inset from each corner of the parent element
- NOT chrome, NOT black — these are warm workshop screws, like what
  you'd find holding a pegboard to a wall

### What the screw SVG should look like
A small circle with:
- Outer edge: #78716C stroke, 1px
- Fill: #A8A29E with a very subtle radial gradient (lighter at the
  upper-left, darker at the lower-right — suggesting a concave surface)
- Phillips cross: two perpendicular lines in #57534E, meeting at
  center, each ~60% of the diameter, with a slight rotation (~38°)
- The cross lines should have slightly rounded ends, not sharp —
  Phillips heads are stamped, not cut

---

## 4. Pushpins (for temporary forms)

### What they are
Round-head pushpins holding temporary forms to the wall — the setup
cards, the How It Works procedure.

### Specs
- Size: 12px diameter
- Color: #0F766E (the teal accent — these are the maker's pins, not
  generic office pins)
- Radial gradient: lighter at 35% 35% (upper-left highlight), darker
  toward the bottom-right — suggesting a rounded dome
- Border: 1px solid #0A5049
- Shadow: 0 2px 3px rgba(28,25,23,0.2) — the pin casts a small shadow
  on the paper below it (it has physical depth)
- Placement: top center of the parent element, offset -6px above
  the top edge (the pin's head sits above the paper, the needle goes
  through it)

---

## 5. Etched Glass Lettering

### What it is
Semi-transparent text where the graph paper grid texture shows
through — like sandblasted lettering on a glass door in an office
lobby. For stylistic labels only: station markers, section origins,
the version chip. NEVER for body text, code, or functional content.

### Specs
- Color: rgba(87, 83, 78, 0.45) — warm ink at 45% opacity (on light
  surfaces) or rgba(214, 211, 209, 0.3) (on dark surfaces)
- Text-shadow: 0 1px 0 rgba(250, 249, 246, 0.6) — a very subtle
  light-edge shadow below the text, like the glass catching light
  at the bottom of each letter
- Letter-spacing: 0.04em — slightly wider than normal, like engraved
  capitals on a building
- Font-size: 10-12px — these are labels, not headlines
- The grid texture MUST be visible through the text — this is what
  makes it "etched" rather than just "light gray text"

---

## 6. File format notes

- Produce as SVG (preferred — scales perfectly, can be styled with
  CSS custom properties) or 2x PNG (for complex textures)
- The chains, screws, and pushpins should be small enough to be
  used as background-image or inline SVG
- The frosted-glass board effect should be CSS (backdrop-filter),
  not an image — the grid texture behind it changes with viewport
  size
- The nav rail texture, if textured beyond flat color, can be a
  1x-height repeating background-image (SVG pattern)

---

## Color reference

| Token | Hex | Use |
|---|---|---|
| paper | #FAF9F6 | Page background |
| paper-dark | #F0EEE8 | Nav rail, aged surfaces |
| grid-line | #B4C3D2 (55% opacity) | Graph paper lines |
| ink | #1C1917 | Primary text |
| ink-soft | #57534E | Secondary text |
| accent | #0F766E | Interactive elements, pushpins |
| metal | #A8A29E | Screw heads, chain links, hardware fill |
| metal-edge | #78716C | Screw borders, chain strokes |
| metal-dark | #57534E | Phillips cross lines, chain shadows |
| glass-edge | rgba(200,212,224,0.8) | Lobby board border |
| frosted | rgba(250,249,246,0.82) | Lobby board fill |
