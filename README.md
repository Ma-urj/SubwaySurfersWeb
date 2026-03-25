# Subway Surfers Web

A browser-based Subway Surfers-style endless runner built with HTML5 Canvas and vanilla JavaScript. No dependencies, no setup — just open and play.

## Play

Open `index.html` in any modern browser.

## Controls

| Input | Action |
|-------|--------|
| `←` / `→` | Switch lanes |
| `↑` / `Space` | Jump |
| `↓` | Slide (duck) |
| Swipe left / right | Switch lanes (touch) |
| Swipe up / down | Jump / slide (touch) |

## Obstacles

| Obstacle | How to avoid |
|----------|-------------|
| **Train** | Switch to a different lane |
| **Hurdle** | Jump over it |
| **Barrier** | Slide under it |

## Features

- Pseudo-3D perspective track with rails, sleepers, and lane dividers
- Night city skyline with randomized buildings and lit windows
- 3 obstacle types with depth-shaded rendering
- Gold coins in line and arc patterns
- Animated player: run cycle, jump tuck, and slide pose
- Speed that ramps up over time with an on-screen speed bar
- Score, coin count, and personal best tracking

## Files

```
SubwaySurfers/
├── index.html   # Page shell and canvas
└── game.js      # All game logic and rendering
```
