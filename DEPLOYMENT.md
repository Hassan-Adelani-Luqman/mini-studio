# Deploying Mini Studio to Netlify

Mini Studio is a static site: `npm run build` produces a `dist/` folder of HTML, CSS, JavaScript and
fonts, and everything runs in the visitor's browser. There is no server, database, API key or
environment variable to set up.

The repository already contains what Netlify needs:

| File | Purpose |
| --- | --- |
| `netlify.toml` | Build command (`npm run build`), output folder (`dist`) and Node version (24) |
| `public/_headers` | Long-term caching for the hashed files in `/assets`, plus basic security headers. Copied into `dist/` on build, so it applies however you deploy |

Pick **one** of the three methods below. Method 1 is recommended: after the one-time setup, every
push to GitHub redeploys the site automatically.

## Before you start

- A Netlify account (the free plan is enough): <https://app.netlify.com/signup>
- For methods 2 and 3, Node.js 20.19+ or 22.12+ on your machine (`node -v` to check).
- Make sure the project builds:

  ```bash
  npm ci
  npm run build
  ```

  The build typechecks the code first, so if it fails here it will fail on Netlify too.

---

## Method 1: Connect a GitHub repository (recommended)

**1. Put the code on GitHub.** The repository is currently local only.

1. On GitHub, create a new, **empty** repository (no README, license or `.gitignore`), for
   example `mini-studio`.
2. In the project folder, connect it and push:

   ```bash
   git remote add origin https://github.com/<your-username>/mini-studio.git
   git push -u origin main
   ```

**2. Create the site on Netlify.**

1. Go to <https://app.netlify.com> and choose **Add new project → Import an existing project**
   (older versions of the dashboard call it **Add new site**).
2. Choose **GitHub** and authorise Netlify if asked. You can limit its access to just this
   repository.
3. Pick the `mini-studio` repository.
4. Netlify reads `netlify.toml` and fills in the settings. Check that they read:
   - **Branch to deploy:** `main`
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`

   Leave everything else as it is. No environment variables are needed.
5. Click **Deploy**.

The first build takes one to two minutes. When it finishes, the site is live at an address like
`https://random-name-123.netlify.app`.

**3. Give it a nicer name (optional).** On the project's overview page choose **Customize →
Manage project name and cover image**, and pick something like `mini-studio-demo` to get
`https://mini-studio-demo.netlify.app`.

**From now on:** every `git push` to `main` deploys automatically. Pull requests get their own
preview URL, so you can check a change before merging it.

---

## Method 2: Netlify CLI (deploy from your machine, no GitHub needed)

```bash
npm install -g netlify-cli     # or put "npx" in front of each command below
netlify login                  # opens the browser to authorise the CLI
```

Then, from the project folder:

```bash
netlify deploy                 # builds and uploads a draft; prints a preview URL
netlify deploy --prod          # builds and publishes to the live URL
```

The first `netlify deploy` asks **What would you like to do?** Choose **Create & configure a new
project**, pick your team, and enter a name (or leave it blank for a random one). The link is saved
in `.netlify/`, which Git ignores, so later deploys go straight to the same project.

To skip the questions, name the project in the command instead:

```bash
netlify deploy --prod --site-name mini-studio-demo
```

Use the draft URL to check everything works, then run `netlify deploy --prod` to publish.

---

## Method 3: Drag and drop (quickest one-off)

```bash
npm ci
npm run build
```

Open <https://app.netlify.com/drop> and drag the **`dist`** folder (not the whole project) onto
the page. The site is live within seconds. To update it later, build again and drag the new `dist`
folder onto the project's **Deploys** page.

---

## Check the live site

Open the URL in a desktop browser and run through this list:

- [ ] The demo timeline plays when you press **Space** or click the preview.
- [ ] The transport bar shows a **WEBGL2** badge (a **CANVAS** badge means the browser has
      WebGL turned off; the app still works through its fallback renderer).
- [ ] Switching the keymap in the header shows the "Switched to Premiere Pro keymap" message.
- [ ] **Export → Save PNG** downloads an image, and **Render** downloads a `.webm` video.
- [ ] The browser console shows no errors.
- [ ] Optional, for the technically minded: `curl -I https://<your-project>.netlify.app/assets/<any file>.js`
      shows `cache-control: public,max-age=31536000,immutable`. (Netlify's local `netlify serve`
      always reports `max-age=0`, so this can only be checked on the live site.)
- [ ] Try it in **Safari** on a Mac. Safari was not available while the app was developed, so
      this is the one browser it hasn't been tested in.

## Custom domain (optional)

In the project, open **Domain management → Add a domain**, enter your domain and follow the DNS
instructions Netlify shows. Netlify provisions an HTTPS certificate automatically once the DNS
records are in place.

## Roll back a bad deploy

Open the project's **Deploys** page, click an earlier successful deploy and choose **Publish
deploy**. The old version goes live immediately; nothing needs rebuilding.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Build log says `tsc: not found` or `vite: not found` | Development dependencies were skipped because `NODE_ENV` is set to `production` in the project's environment variables. Remove that variable and redeploy. |
| Build fails with a TypeScript error | The build typechecks first. Run `npm run build` locally to see the same error, fix it, and push again. |
| Build complains about the Node version | `netlify.toml` asks for Node 24. Check that no `NODE_VERSION` environment variable in the dashboard overrides it with an older version. |
| "Page not found" after a successful build | The publish directory must be `dist`. It comes from `netlify.toml`; check that the dashboard doesn't override it. |
| The site still shows the old version | Reload the page. `index.html` is always revalidated, so a normal refresh picks up the new deploy. Also check that the latest deploy on the **Deploys** page says **Published**. |
| Export downloads nothing | The browser blocked the download. Allow downloads for the site and try again. |
| Video render is slow | Rendering happens in real time in the viewer's browser: an 18-second timeline takes about 19 seconds. Keep the tab visible while it renders. |

## Notes

- The app needs no special server headers: it doesn't use `SharedArrayBuffer`, so the
  cross-origin isolation headers (COOP / COEP) that some browser video tools require aren't needed.
- There are no client-side routes, so no redirect rules are needed.
- Everything a visitor imports or exports stays in their own browser; nothing is uploaded to Netlify.
