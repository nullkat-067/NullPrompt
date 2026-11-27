Build a single-page developer portfolio website called "GoKiL" using only HTML, CSS, and vanilla JavaScript. No build step, no frameworks, no backend.

Stack and file layout
- index.html at project root
- css/style.css
- js/main.js
- assets/ for images and icons

Design
- Dark mode only. Palette: background #0a0a0a, surface #141414, accent #00ff9d, text #eaeaea, muted #888888, border #2a2a2a.
- Terminal-inspired feel: monospace for headings and code snippets, subtle accent glow, thin borders, border-radius no larger than 4px.
- Professional and clean: generous whitespace, consistent 8px spacing rhythm, system sans-serif for body, system monospace for headings and code.

Sections (one page, scroll-driven)
1. Sticky navbar: logo "GoKiL" and links About, Skills, Projects, Contact. Hamburger menu below 768px.
2. Hero: name, role (Full-Stack Developer), short tagline, CTA button to Projects, blinking cursor effect.
3. About: short bio and experience summary.
4. Skills: grouped into Frontend, Backend, Tools with simple progress indicators.
5. Projects: responsive grid (1 col mobile, 2 col tablet, 3 col desktop). Cards show title, description, tech tags, and link. Hover lifts card and applies accent border glow.
6. Contact: email link, social links, and a contact form (name, email, message). Submit prevents reload, shows a temporary toast, and clears the form. No backend.

Behavior
- Smooth scroll for nav links.
- Mobile menu toggles via JavaScript and closes when a link is clicked.
- Respect prefers-reduced-motion.
- Accessible: semantic HTML, aria-labels, visible focus states, contrast ratio at least 4.5:1.
- No console errors; all images use alt text or placeholders.

Verification
- Open index.html directly in a browser.
- Confirm dark theme loads without a white flash.
- Resize to 375px width; verify hamburger menu opens and closes.
- Click each nav link; page scrolls smoothly to the section.
- Submit the contact form; toast appears and form resets.
- Run an HTML/CSS/JS linter if available; no critical errors.

Assumption: GoKiL is a personal developer brand; all copy is placeholder and should be replaced by the owner.
