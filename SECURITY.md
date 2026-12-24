# Safety problems

Heme is an early version made by one person. Nobody independent has checked how safe it is yet, and there is no
release with a signing key. Keep nothing important in it.

## Telling us about a hole

Please don't open a public issue. Use GitHub's private reporting instead: on this repository's page, **Security**,
then **Report a vulnerability**. Only you and the maintainer see what you write there.

Helpful to know:

- what somebody could do, and to whom: a hub, a device in a circle, a shared list, a widget, a page;
- the steps, or a ledger or recording that shows it (`node tools/replay.mjs FILE` plays one again);
- which body and which commit.

When it is fixed, the fix and an advisory are published together, and you are named
there unless you would rather not be. This is a project of one person in their own time: there is no money for
reports, and no promise of a date.

## What counts

Everything in this repository: the kernel in `core/`, every body in `body/`, the hubs, the companion and the other
helpers, the build scripts and the workflows. A widget is code that Heme runs: a widget that gets more than it said it
may touch is a hole in Heme.

Holes in Blood itself, in Linux, Alpine, a browser, or another program Heme uses belong to them first. Tell us too if
Heme makes one worse.

## What isn't promised yet

- Nothing here is audited. The keys of the circle had three outside reviews; what they found is closed or named as open ([the keys](docs/KEYS.md));
  the other protocols and Blood's cryptography have had none.
- A hub can't read a circle, but it can hold messages back and see when and how much is sent.
- Each device of a circle has keys of its own, and [the keys](docs/KEYS.md) says exactly what that reaches and what not: no healing
  after a key was copied unnoticed, and nothing against a later quantum computer for whoever held the invitation. A circle made
  by an older Heme shares one secret among its devices until all of them have a newer Heme; the devices panel says so.
- The page served by a hub is Heme itself: a bad server could hand out a bad page ([Anywhere](docs/ANYWHERE.md)).
- The images aren't signed for Secure Boot. On a Linux desktop the ledger's key lies beside it.
