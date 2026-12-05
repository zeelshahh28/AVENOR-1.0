# Navigation fix

The Express server previously served only CSS, JavaScript and image folders as static assets. Requests for pages such as `/shop.html`, `/intelligence.html`, `/network-lab.html` and `/integrations.html` therefore reached the catch-all handler, which returned `index.html`. The links looked clickable but displayed the homepage again.

The server now has explicit authenticated routes for every application page. The `data` folder is also served because the homepage loads its API directory dataset from `/data/free-api-library.js`. Unknown routes now return HTTP 404 instead of silently returning the homepage.

## Run

1. Open this folder in VS Code.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and configure your local settings.
4. Run `npm start`.
5. Open `http://localhost:3000` and sign in.
6. Click each navigation item. Each should open its own page.

Do not open the HTML files directly with `file://`; use the server.
