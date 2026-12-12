# Agam Gourmet — Semi E-Commerce Website & Admin Portal

A static, GitHub Pages-ready website and content management portal for **Agam Gourmet**, built with pure **HTML5**, **CSS3**, **Vanilla JavaScript (ES6+)**, **JSON**, **LocalStorage**, and **Web3Forms**.

Zero backend servers, databases, or server-side runtimes are required.

---

## Project Structure

```text
agam-gourmet/
├── index.html              # Public storefront (Home, Products, Customers, About Us, Contact Us)
├── admin.html              # Password-protected Admin Portal
├── css/
│   ├── style.css           # Public storefront stylesheet
│   └── admin.css           # Admin Portal dashboard stylesheet
├── js/
│   ├── config.js           # Storage keys, SHA-256 helper, image limits, JSON schema validator
│   ├── storage.js          # Repository fetch, LocalStorage draft persistence, image compression, JSON export
│   ├── products.js         # Product catalog, category filters, and per-product gallery lightbox
│   ├── customers.js        # Continuous horizontal marquee customer showcase
│   ├── app.js              # Storefront bootstrap & Web3Forms submission handler
│   └── admin.js            # Admin Portal controller (all 10 sections)
├── data/
│   └── data.json           # Authoritative JSON website content store
└── assets/
    └── images/             # Product photography, editorial images, and SVG logos
```

---

## Deploying to GitHub Pages

1. Create a new GitHub repository (or use an existing one) and upload all project files (`index.html`, `admin.html`, `css/`, `js/`, `data/`, `assets/`).
   - Every asset, script, and JSON fetch uses relative paths (`./data/data.json`, `./css/style.css`, `./assets/images/...`), so the site works cleanly on both custom domains and GitHub project URLs (`https://<username>.github.io/<repo-name>/`).
2. In your GitHub repository, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select your `main` branch and `/ (root)` folder, and click **Save**.
4. Your site will be live at your GitHub Pages URL within a minute or two.

---

## Using the Admin Portal (`/admin.html`)

Open `admin.html` relative to your site URL (for example, `https://<username>.github.io/<repo-name>/admin.html` or click **Admin Portal** in the website footer).

- **Default Initial Password:** `agam2026`
- **Important Security Note:** Because GitHub Pages is static hosting with no backend server, the login screen acts as a client-side access gate rather than server-enforced authentication. Do not store confidential secrets in `data.json`.
- **Change Password:** Go to **8. Admin Settings → Change Admin Password**, enter your current password, set a new password, save, and export `data.json` so the updated password hash is persisted to your repository.

---

## Updating Website Content (Export & Publish Workflow)

Static websites hosted on GitHub Pages cannot write directly to your GitHub repository from the browser. Instead, Agam Gourmet uses a transparent browser-to-GitHub workflow:

1. Open `admin.html` and sign in.
2. Edit homepage banners, products, product image galleries, customer logos, About Us details, contact channels, or settings.
3. Changes are saved immediately in your browser's `localStorage` so you can preview them live via **Preview Site**.
   - Note: `localStorage` edits are visible only in that specific browser until published.
4. Click **Export data.json** (top bar or **9. JSON Data Management**) to download the complete updated `data.json` file.
   - Uploaded JPG/JPEG/PNG/WEBP images are automatically resized and compressed in-browser into portable Base64 Data URLs inside the exported JSON. You may also reference relative paths (`./assets/images/...`) or externally hosted image URLs.
5. Replace `data/data.json` in your GitHub repository with the exported file, then commit and push.
6. Once GitHub Pages finishes redeploying, all visitors will see your updated content.

You can also import a previously exported JSON backup under **9. JSON Data Management → Import JSON Backup**, or discard local browser edits and restore the live repository `data/data.json`.

---

## Configuring the Contact Form (Web3Forms)

The **Contact Us** form submits directly from the visitor's browser to Web3Forms (`https://api.web3forms.com/submit`) with honeypot spam protection:

1. Visit [web3forms.com](https://web3forms.com/) and create a free Access Key tied to your destination email address.
2. Open **Admin Portal → 7. Contact Form Settings**.
3. Replace `YOUR_WEB3FORMS_ACCESS_KEY` with your Web3Forms Access Key and save.
4. Export `data.json` and update `data/data.json` in your GitHub repository.

*(Note: The Web3Forms Access Key is a public client-side routing identifier visible in browser requests—never paste private API secrets into frontend configuration.)*
