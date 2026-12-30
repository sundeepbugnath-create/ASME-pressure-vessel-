# Full Kit

A men's wardrobe app. Photograph clothes you own or are thinking of buying, and it builds outfits from them.

- `engine.js`: garment types, colors, outfit scoring, purchase value, closet gaps (no DOM)
- `garments.js`: drawings for pieces without a photo
- `samples.js`: the sample closet
- `avatar.js`: the 3D figure on the home screen (three.js), its looks, and clothes fitted to its body
- `photo-fit.js`: turns a clothing photo into fabric wrapped round the figure, using the cut-out or points Claude marks
- `app.js`, `index.html`: interface, photo handling, storage

Plain HTML and JavaScript, no build step. It runs as a Claude artifact, which provides storage (`db`, `assets`, `user`)
and photo recognition and the stylist (`sample`). Opened anywhere else it works, but nothing is saved.

Try it locally: `python3 -m http.server` in this folder. Test the engine: `node engine.test.js`.
