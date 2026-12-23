# Working on Heme

- Read `docs/DESIGN.md` first. Its Contracts section is what the parts agree on.
- Read Blood's own skill before writing Blood: `./in.sh cat /opt/blood/toolchains/v0.0.19/share/skill/SKILL.md`, and `references/language.md`, `traps.md` and `errors.md` beside it. `blood guide std` and `blood map --sig 'std.text.*'` answer the rest.
- `./in.sh CMD` runs in the build container. `cd core && ../in.sh blood check` and `blood test NAME` are the inner loop; `tools/build-all.sh` builds everything into `out/`.
- All of `core/` is one namespace, `heme`: top-level names must not clash. There are no imports.
- The kernel has no imports, no floats and no clock of its own. The same events must give the same picture on every machine.
- Text from the web, a peer or a widget is never trusted: check sizes, never index past the end. A trap restarts the whole kernel.
- `a - b` traps below zero; use `less(a, b)`.
- Heme is for everybody, not for developers: everything works by touch, mouse, keys and voice, and the screen uses words a child or a grandparent knows. No answer teaches a command when a sentence would do.
- Comments say why, in plain words. No banners.
