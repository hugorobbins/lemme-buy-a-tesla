# Petrol vs Electric

Simple static calculator for comparing a petrol/diesel car against an electric
car over a chosen ownership period.

## What it models

- Purchase price
- Annual mileage
- Petrol or diesel fuel economy in UK mpg
- Fuel price in GBP per litre
- Electric-car efficiency in kWh per 100 km
- Electric-car charging mix across home and public charging
- Annual maintenance
- Annual tax / VED
- Optional estimated end-of-period value

## What it leaves out in v1

- Insurance
- Finance / APR
- Repairs outside the maintenance allowance
- Battery degradation
- Charging time and convenience
- Range planning

## Core formulas

Petrol/diesel annual fuel cost:

```text
(annual miles / UK mpg) * 4.54609 * fuel price per litre
```

Electric-car annual charging cost:

```text
((annual miles * 1.60934) / 100) * kWh per 100 km * weighted electricity price
```

Weighted electricity price:

```text
sum(charge source price * share) / sum(shares)
```

Total ownership cost:

```text
purchase price + (annual running cost * ownership years) - estimated end value
```

Leave the end-value inputs at `0` if you want to ignore depreciation.

## Files

- `index.html`: app structure
- `styles.css`: layout and visual styling
- `app.js`: calculations, rendering, local storage, and chart drawing

## Usage

Open `index.html` directly in a browser or serve the folder with any static
server.

## Publish on GitHub Pages

This project is already set up for the simplest GitHub Pages route: serve the
repository root from the `main` branch.

1. Create a new **public** GitHub repository.
   Suggested name: `petrol-vs-electric`
2. In this folder, add your remote:

```bash
git remote add origin https://github.com/YOUR_USERNAME/petrol-vs-electric.git
```

3. Commit and push:

```bash
git add .
git commit -m "Initial publish"
git push -u origin main
```

4. On GitHub, open:
   `Settings` -> `Pages`
5. Under `Build and deployment`, choose:
   - `Source`: `Deploy from a branch`
   - `Branch`: `main`
   - `Folder`: `/(root)`

Your site will then be available at:

```text
https://YOUR_USERNAME.github.io/petrol-vs-electric/
```

If you want me to, I can also stage everything so you only need to run the
commit and push commands.
