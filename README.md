# Memorisation app

An app for memorising the Quran about five lines a day. Right now it holds one page: a listening test that checks whether [Tilawa](https://github.com/yazinsai/tilawa) can follow a recitation of Al-Baqarah 1-4 in Safari on an iPhone.

```bash
npm ci
npm run assets   # downloads the listening models into public/v6 (not committed)
npm run dev
```

The microphone only works on `localhost` or over https.

`CLIP=<16 kHz mono wav of Yā-Sīn 1-5> npm run test:e2e` plays a recording into the built page. Run `npm run build` first.

Pushing to the default branch publishes the page to GitHub Pages. This needs Settings > Pages > Source set to "GitHub Actions" once.

## Credits

- Listening engine: [Tilawa](https://github.com/yazinsai/tilawa) (MIT).
- Quran text: [Tanzil](https://tanzil.net) Uthmani text (CC BY 3.0).
- Font: DigitalKhatt V2 (`public/fonts/OFL-DigitalKhatt.txt`).
