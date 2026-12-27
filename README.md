# Duvet — Desktop Client

A Discord-like communication platform for developers. Native desktop app built with **Electrobun** + **SvelteKit**.

## Architecture Overview

Duvet is a monorepo with three services:

```
┌─────────────────────────────────────────────────────────┐
│  Desktop Client (Electrobun + SvelteKit)                │
│  ├── REST API calls ──► api/    (Go/Gin + PostgreSQL)   │
│  └── WebSocket ──────► gateway/ (Go + Pion WebRTC)      │
│                            └── Redis pub/sub            │
└─────────────────────────────────────────────────────────┘
```

| Service      | Stack                                                   | Purpose                                                         |
| ------------ | ------------------------------------------------------- | --------------------------------------------------------------- |
| **api/**     | Go, Gin, PostgreSQL, sqlc, Redis                        | REST API — auth, users, spaces, rooms, roles, invites, messages |
| **gateway/** | Go, Gin, gorilla/websocket, Pion WebRTC, Redis          | Real-time WebSocket events, WebRTC SFU voice chat               |
| **desktop/** | Electrobun, SvelteKit 2, Svelte 5, Tailwind CSS 4, Vite | Native desktop client with custom titlebar and split-pane views |

## Desktop — Project Structure

```
desktop/
├── electrobun.config.ts          # Electrobun app config (icons, build, copy rules)
├── AppIcon.icon/                 # macOS's Liquid Glass icon (Icon Composer)
├── icon.iconset/                 # macOS iconset + Windows .ico
├── src/
│   ├── bun/
│   │   └── index.ts              # Electrobun main process — window creation, RPC, HMR detection
│   └── mainview/                 # SvelteKit app (the entire UI)
│       ├── svelte.config.js      # SvelteKit config (static adapter, prerender)
│       ├── vite.config.ts        # Vite config (Tailwind, proxy rules)
│       └── src/
│           ├── routes/           # SvelteKit pages
│           │   ├── (auth)/       # Auth pages (sign-in, sign-up, forgot-password)
│           │   ├── app/          # Main application view (chat, channels, voice)
│           │   └── invite/       # Invite link handler
│           └── lib/              # Shared modules
│               ├── api/          # REST API client modules
│               │   ├── auth.ts
│               │   ├── spaces.ts
│               │   ├── rooms.ts
│               │   ├── roles.ts
│               │   ├── messages.ts
│               │   ├── invites.ts
│               │   ├── user.ts
│               │   └── ws/
│               │       └── connection.ts   # WebSocket gateway client (events, resume, WebRTC)
│               ├── components/   # Svelte 5 UI components
│               │   ├── Chat/               # Message list, input, embeds
│               │   ├── SpaceNav/           # Spaces column: their rooms, DMs, pinned Spaces
│               │   ├── ChannelsSidebar/    # Channel tree per space
│               │   ├── GuildMemberSidebar/ # Member list with roles
│               │   ├── VoiceChat/          # WebRTC voice channel UI
│               │   ├── ServerSettings/     # Space settings modal
│               │   ├── PaneView/           # Split-pane tab layout
│               │   ├── Header/             # App header with drag region
│               │   ├── GifPicker/          # GIF search and picker
│               │   └── ...                 # Invite modals, embeds, avatars
│               ├── types/
│               │   └── index.ts            # TypeScript types (Space, Room, Role, Member, Message, etc.)
│               ├── stores.svelte.ts        # Svelte 5 reactive state (session, spaces, messages, voice)
│               ├── permissions.ts          # Client-side permission resolver (mirrors gateway logic)
│               ├── pane.ts                 # Split-pane tree layout utilities
│               ├── electrobun-rpc.ts       # RPC bridge to native Electrobun layer
│               ├── window-controls.ts      # Custom titlebar window controls
│               └── common/
│                   └── common.ts           # API/WS host URLs
```

## Getting Started

### Prerequisites

- [Bun](https://bun.sh/) >= 1.3
- [Electrobun CLI](https://electrobun.dev/) (installed via `electrobun` dependency)
- On macOS, Xcode 26 or later (its command line tools and the macOS 26 SDK): every build compiles the app's own
  libraries in `native/macos` with `scripts/build-native.ts`, the sidebar's Liquid Glass (`liquid_glass.mm`) and the
  traffic lights' place in the title line (`window_buttons.mm`). The app it builds still runs on macOS 14 and 15,
  with the older blur there. It compiles the app's Liquid Glass icon too (`AppIcon.icon`, with Xcode's
  `actool`), which takes macOS 26 as well: on macOS 15 `actool` mostly crashes, and the app gets the iconset's icon alone.

### Install

```bash
cd desktop
bun install
cd src/mainview && bun install && cd ../..
```

### Development

**Standard dev** (builds SvelteKit first, then launches Electrobun):

```bash
bun start
```

**HMR dev** (Vite dev server + Electrobun in parallel — live reload on file changes):

```bash
bun run dev:hmr
```

> In HMR mode, the Vite dev server runs on `localhost:5173`. The Electrobun main process detects it automatically and loads the dev URL instead of the static build.

**Electrobun only** (skips SvelteKit build, useful after first build):

```bash
bun run dev
```

### Production Build

```bash
bun run build:canary
```

### Formatting

```bash
bun run format          # auto-fix
bun run format:check    # check only
```

### Nix

**Development shell** ([devenv](https://devenv.sh/)): `devenv shell` (or `direnv allow`) installs the
dependencies and swaps Electrobun's downloaded binaries (CLI, bun, CEF) for Nix-patched ones
(`nix/electrobun.nix`), including the audio (ALSA/PulseAudio/PipeWire), video (VA-API, Vulkan, GL)
and GTK libraries the call UI needs. Then `bun start` etc. work as above.

**Run or install the app** (x86_64-linux):

```bash
nix run github:<owner>/desktop-electrobun        # or `nix run .` in a checkout
nix profile install .                            # or add `overlays.default` to your NixOS config
```

The package is built with `electrobun build --env=dev`, which yields a plain app directory; the
other environments produce a self-extracting installer that unpacks into `$HOME` at first run.

**End-to-end encryption on Linux:** an x86_64 build carries the core, `native/core/linux-x64/libduvet_e2e_ffi.so`,
in `Resources/app/native/`, and the Nix package carries it unchanged (Nix's loader finds the `libgcc_s` it needs in
gcc's own). The core keeps its database's key in the Secret Service (GNOME Keyring, KWallet) when the session has one,
and otherwise in a file beside the database that only your user can read. It needs glibc 2.34, under the 2.38 that
Electrobun's own native wrapper needs (Ubuntu 24.04, Debian 13, Fedora 39 or later).

Maintenance:

- Bumping `electrobun` in `package.json` also needs `version` and `hashes` in `nix/electrobun.nix`
  (the build asserts they match).
- Changing either `bun.lock` needs a new `outputHash` for `nodeModules` in `nix/package.nix`: set it
  to `lib.fakeHash`, build, copy the hash from the error.
- Screen capture on Wayland goes through PipeWire and the desktop portal, so `pipewire` and an
  `xdg-desktop-portal` backend must run on the host (they do on a standard NixOS desktop).
- GPU drivers come from the host (`/run/opengl-driver/lib` on NixOS); on other distros use
  [nixGL](https://github.com/nix-community/nixGL), else CEF falls back to software rendering.

## API Service (`api/`)

Go REST API using Gin, PostgreSQL (pgx + sqlc), and Redis for session/cache.

**Key endpoints:**

| Method | Path               | Description                    |
| ------ | ------------------ | ------------------------------ |
| POST   | `/api/auth/signin` | Register new user              |
| POST   | `/api/auth/login`  | Login (returns session token)  |
| GET    | `/api/users/me`    | Get current authenticated user |

**Database** — 12 tables managed via SQL migrations: users, sessions, spaces, rooms, roles, members, room overwrites, invite links, friends, etc.

## Gateway Service (`gateway/`)

Real-time WebSocket server + WebRTC SFU for voice.

- **WebSocket**: event dispatch (message create/delete, user status, space updates, voice state)
- **WebRTC**: SFU-style voice rooms via [Pion](https://github.com/pion/webrtc) — per-user audio tracks, mute/deafen
- **Permissions**: bitfield-based role permissions with room-level overwrites (mirrors Discord's model)
- **Redis pub/sub**: cross-service event propagation

**Permission flags**: `Administrator`, `ViewChannels`, `SendMessages`, `ManageMessages`, `ManageChannels`, `ChangeNickname`, `JoinVoice`, `SpeakInVoice`, `ManageRoles`, `ManageInvites`, `CreateInvites`

## Notes

- Scripts are now fully Bun-native (`bun --cwd ...`) and no longer depend on `.sh` wrappers.
- `AppIcon.icon/` is the macOS icon, an Icon Composer document of the logo's layers: Liquid Glass on macOS 26, in light, dark and tinted, and the flat version Xcode makes of it on older ones. `scripts/app-icon.ts` compiles it and puts it in the app; a build that can't compile it has the iconset's icon.
- The `icon.iconset/` folder contains all macOS icon sizes + a `.ico` for Windows (Linux uses its 256 px PNG). Every icon is drawn from Duvet's logo, `src/mainview/src/lib/assets/icon.svg` (the same file as `mobile/assets/logo/app-icon-colored.svg`): the macOS sizes on Apple's icon grid (the rounded square at 824 of 1024, with the template's shadow), the `.ico`, `lib/assets/icon.png`, the favicon and the Windows toast icon (`src/bun/notification-icon.png`) edge to edge.
- The app uses `@sveltejs/adapter-static` to pre-render pages as static HTML that Electrobun loads via `views://` protocol. In HMR mode, it loads directly from the Vite dev server instead.
