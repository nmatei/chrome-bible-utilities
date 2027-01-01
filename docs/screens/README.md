# Images and GIFs

Generated with the real extension, **don't edit them by hand**:

```bash
npm run demo                  # everything
npm run demo -- images        # or: gifs, video
npm run demo -- pins          # image and GIF of one scene
npm run demo -- draw video    # from the last recording, without opening bible.com again
```

What happens in each scene, the texts and the sizes are in [scripts/demo/scenes.mjs](../../scripts/demo/scenes.mjs).

Needs Chrome, `ffmpeg`, internet and the parallel page saved by `npm run capture-pages`: bible.com refuses the parallel view in an automated browser. If bible.com shows its bot check, solve it in the window that was opened.

| File                       | Size      | Used in                                                |
| -------------------------- | --------- | ------------------------------------------------------ |
| `*.gif`                    | 896x504   | [README](../../README.md)                              |
| `store/*.jpg`              | 1280x800  | Chrome Web Store, Screenshots (`settings.jpg`: README) |
| `store/parallel-small.jpg` | 440x280   | Chrome Web Store, Small promo tile                     |
| `store/marquee.jpg`        | 1400x560  | Chrome Web Store, Marquee promo tile                   |
| `docs/demo/demo.mp4`       | 1920x1080 | YouTube (no audio)                                     |
| `bit.ly_project-bible.jpg` | 450x543   | README, QR code (not generated)                        |
