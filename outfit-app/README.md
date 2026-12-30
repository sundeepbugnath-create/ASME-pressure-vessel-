# Full Kit

A men's wardrobe app. Photograph clothes you own or are thinking of buying, and it builds outfits from them.

- `engine.js`: garment types, colors, outfit scoring, purchase value, closet gaps (no DOM)
- `garments.js`: drawings for pieces without a photo
- `samples.js`: the sample closet
- `app.js`, `index.html`: interface, photo handling, storage

Plain HTML and JavaScript, no build step. It runs as a Claude artifact, which provides storage (`db`, `assets`, `user`)
and photo recognition and the stylist (`sample`). Opened anywhere else it works, but nothing is saved.

Try it locally: `python3 -m http.server` in this folder. Test the engine: `node engine.test.js`.
