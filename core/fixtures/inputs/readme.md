# Voisynk

Voisynk reads text aloud and **highlights each word** as it is spoken. It runs *entirely offline*, so your documents never leave your machine.

![Voisynk reading a README](docs/screenshot.png)

## Getting started

1. Install the dependencies with `npm install`.
2. Copy `.env.example` to `.env`.
3. Start the app:

```sh
npm run dev
```

See the [installation guide][install] or the [FAQ](https://voisynk.dev/faq "Frequently asked questions") if you get stuck.

## Features

- Word-level highlighting
- Works with ~~cloud~~ local voices
- Reads code, file names like `users.json`, and URLs such as https://voisynk.dev

### Roadmap

- [x] Plain text and Markdown
- [x] Code blocks
- [ ] Tables
- [ ] PDF support

> **Note:** Voisynk is an experiment. Expect rough edges &amp; breaking changes.

---

| Shortcut | Action |
|----------|--------|
| Space | Play or pause |
| Esc | Stop |

Written with \*care\* by the Voisynk team &copy; 2026.

[install]: https://voisynk.dev/docs/install
