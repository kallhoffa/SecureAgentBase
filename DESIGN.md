# DESIGN.md — SecureAgentBase Visual Direction

> Anti-slop R-37: this file is the source of direction. The agent transcribes
> the product owner's choices; it does not invent content for this file.

## Identity

**A makerspace.** Someone clever has laid out the tools for you, but you
still need to go build. The space is warm, organized, and honest. Nothing
is decorated for decoration's sake. Every tool has a label, a place, and
a purpose. The page feels like walking up to a well-stocked workbench:
everything you need is within reach, clearly marked, and ready to use.

This is NOT a corporate landing page, a dark developer tool, or a
marketing site. It is the front desk of a workshop.

## Dials

| Dial | Value | Anchor |
|---|---|---|
| **ENERGY** | 2 — Balanced | Says hello with confidence, doesn't shout |
| **RHYTHM** | 1 — Calm | Uniform, predictable. The grid is the rhythm |
| **MOTION** | 1 — Calm | Hover states and transitions only. No scroll-reveal, no parallax |

## Palette

**Graph paper.** Warm paper with fine blue lines.

| Token | Hex | Role |
|---|---|---|
| `--paper` | `#FAF9F6` | Page background. Warm off-white, never pure white |
| `--paper-dark` | `#F0EEE8` | Alternating section background. Same paper, slightly aged |
| `--grid-line` | `#C8D4E0` | The graph paper lines. Muted blue, visible but not competing |
| `--ink` | `#1C1917` | Primary text. Warm dark, not pure black |
| `--ink-soft` | `#57534E` | Secondary text. Warm gray |
| `--accent` | `#0F766E` | Interactive elements. Teal-green, the color of a checked box |
| `--accent-warm` | `#D97706` | Warnings. Amber, like tape on a workbench |
| `--success` | `#059669` | Verified/green-gate indicators |

**Why these colors:** The product's identity is graph paper, the maker's
canvas. The paper is warm (approachable, not clinical). The lines are blue
(the color of technical drawings, not AI default purple). The accent is
teal-green (the color of something that has been verified, tested, and
passed a gate). No pure black, no pure white. Everything is slightly warm,
like a well-used notebook.

**Palette limit:** paper, grid-line, ink, accent. Four. The amber is for
warnings only. R-29 compliant.

## Typography

**Clean sans.** System font stack (`-apple-system, BlinkMacSystemFont,
"Segoe UI", Roboto, sans-serif`). No Inter import needed.

**Why:** The typeface is invisible on purpose. Graph paper is the texture;
the content is the drawing. A distinctive font would compete with the
grid identity. System fonts load instantly (R-40), look correct on every
platform, and let the graph paper texture carry the visual identity.

**Sizing:** Standard scale. 16px base, 1.5 line height. Headings go larger;
body text stays readable. No extreme sizes.

## Mood (one sentence)

*I am capable. This magic does most of the work, now I can build,
anywhere, with more reassurance than before.*

## What this means for each surface

### Landing page

The front desk of the makerspace. You see the tools laid out, you see
where to start, you get the confidence that the space is well-run.

- Hero: the workshop's welcome sign. Clean text on graph paper. No
  gradient, no glow. The grid IS the visual interest.
- Feature cards: labeled tool drawers. Each one has a name and a one-line
  description, like labels on a pegboard. They can be different sizes
  (some tools are bigger than others).
- The Discord mock: a snapshot of someone using the tools. It looks like
  a photo pinned to the workshop wall, not a floating glass panel.
- How it works: the instructions on the wall. Numbered, clear, the same
  as the safety poster in a real makerspace.

### Wizard (infra-setup)

The workbench itself. You're sitting down to set up your tools. Each
step is a labeled station. The graph paper texture makes the long form
feel like you're filling out a workshop intake form, not a corporate
survey. Success messages feel like getting a green checkmark on an
inspection card.

### Footer

The back wall of the makerspace. Simple, utilitarian. The maker's mark
(copyright), the safety notices (privacy/terms), and the address
(GitHub link). No decorative columns.

## Mounting Rules (2026-12-07, refined)

Nothing floats naked above the grid. Every element is mounted with
visible hardware, and the hardware says what the element IS:

1. **Code blocks: corner screws.** All code surfaces (hero mock, CLI
   snippets, any future terminal output) get four screws. Screws say:
   permanent, official, bolted. Code does not move.
2. **The hero is a lobby board: frosted glass, hung from chains to
   unseen mounting above the screen.** The hero panel is the largest
   element on the page — the directory board you read when you walk
   into a building. Frosted glass (semi-transparent warm backdrop,
   backdrop-filter blur) with chain attachments at the top.
3. **Pinned cards: pushpin.** Forms, procedures, checklists — anything
   temporary that a person updates.
4. **Flat cards: no hardware.** Tool-drawer labels painted directly
   on the pegboard.
5. **Etched-glass lettering: stylistic labels only.** Semi-transparent
   text where the grid texture shows through, like sandblasted lobby
   lettering. Station markers, section origins. Never body text,
   never code, never functional instructions — those are fully
   opaque on solid surfaces.

**Text placement rule:** no text floats directly above grid lines
with nothing behind it. Body text sits on solid surfaces (opaque
panels, cards). Naked text above the grid is hard to read — the
grid competes with the letters. Section headings may sit on the
grid ONLY if they are etched (large, stylistic) — anything smaller
or denser needs a solid surface behind it.

**Chains are for the hero only.** The lobby board hangs. Code blocks
do NOT get chains — they get screws. A chain above a code snippet
inside a card is redundant attachment (the card is already pinned;
the code inside it is screwed).

## What this design explicitly rejects

- Cold dark mode (the makerspace is warm and lit)
- Blue-purple gradients (graph paper is warm with fine lines)
- Glow effects (nothing in a real workshop glows)
- Glassmorphism (the tools are solid, not translucent)
- Bold motion (the workshop is steady, things stay where you put them)
