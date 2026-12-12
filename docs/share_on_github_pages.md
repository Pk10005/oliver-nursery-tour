# Sharing Oliver's 3D Nursery Walkthrough on GitHub Pages (No Python Needed!)

Your 3D walkthrough is **100% static HTML + CSS + JavaScript + Three.js**. Python is only used locally on your Mac to save edits back to disk—when hosted on GitHub Pages, everything runs directly inside any browser (iPhone, iPad, Mac, Windows) with zero backend!

> **Privacy First:** The included `.gitignore` automatically excludes `references/` (your personal apartment photos & floor plan containing your home address) and `docs/PROJECT_CONTEXT.md`. Only the 3D walkthrough app, room dimensions JSON, and the 4 clean photorealistic mockups are published.

---

## 60-Second GitHub Pages Setup

1. **Create a new GitHub repository** at [github.com/new](https://github.com/new) (e.g., `oliver-nursery-tour`, set to Public for free GitHub Pages, or Private if you have GitHub Pro). Leave "Initialize with README" unchecked.
2. **Push your workspace from Terminal:**
   ```bash
   cd "/Users/paul/Documents/Antigravity Projects/Nursery Redesign"
   git init
   git add .
   git commit -m "Launch Oliver's Nursery 3D Walkthrough & Lookbook"
   git branch -M main
   git remote add origin https://github.com/<YOUR-USERNAME>/oliver-nursery-tour.git
   git push -u origin main
   ```
3. **Enable GitHub Pages:**
   - Open your repo on GitHub → **Settings** → **Pages** (left sidebar).
   - Under **Build and deployment**, set **Source** to `Deploy from a branch`, select `main` and `/ (root)`, and click **Save**.
4. **Text Your Mom & Wife the Special Showcase Link (~1 minute later):**
   - **Direct Family Showcase Link (Recommended for Mom!):**
     `https://<YOUR-USERNAME>.github.io/oliver-nursery-tour/?mode=tour`
     *(Opens straight to a warm welcome card → 23-second Guided 3D Tour, Day/Sunset/Night moods, Open/Close Curtains, 5×5 vs 4×4 toggle, and the full-screen Real-Life Photo Lookbook!)*
   - **Full Designer 2D + 3D Studio Link (For You & Your Wife):**
     `https://<YOUR-USERNAME>.github.io/oliver-nursery-tour/`
