# TutorNote AI landing page

A four-page responsive website for TutorNote AI, a prototype that helps tutors
at small tuition centres turn lesson notes into parent progress reports.

Project for **BELLS Module 1: UX Design and User Interface Theory**, by Edward.
The TutorNote AI prototype shown in the screenshots was built earlier, for Module 8.

## Open it

Open `index.html` in a browser. There is nothing to install: Bootstrap 5.3.9 and
the fonts are included in the project.

## Pages

| File | Purpose |
|---|---|
| `index.html` | The problem, who it is for, and the main benefit |
| `how-it-works.html` | Four steps with screenshots, and the automatic checks |
| `sample-report.html` | A sample parent report and practice questions |
| `faq-contact.html` | FAQ and a demo contact form (nothing is sent) |

## Where each requirement is met

| Requirement | Where |
|---|---|
| Target user group and problem | `index.html`, hero and the section below it |
| Features that solve the problem | `how-it-works.html`, `sample-report.html` |
| Inner site navigation | Navbar and footer on every page |
| Other HTML elements | `nav`, `main`, `section`, `article`, `table`, `form`, `ul`, `img` and more |
| Semantic HTML and accessibility | Skip link, labelled `nav`, one `h1` per page, `ol` for the steps, table `caption` and `scope`, form labels, alt text, visible keyboard focus |
| Font properties | `css/style.css`, parts 1 and 2 |
| ID selector | `#hero`, `#contact-form` |
| Class selector | `.notebook`, `.report-preview`, `.step` and more |
| Padding and margin | `.section`, `.step-number` and more |
| Media queries | `css/style.css`, part 8 |
| Three framework components | Bootstrap navbar, cards, accordion (also alert and badge) |
| Framework layout tool | Bootstrap grid: `container`, `row`, `col-lg-*`, and `col-12 col-md-4` for the three cards on `index.html` |
| AI-generated responsive layout | `.notes-to-report` Flexbox and the Bootstrap grid; see the “Responsive layout prompt” below |
| AI-generated hero image and logo | `images/hero.png`, `images/logo.png` |
| Public web address | <https://ed-palmer0418.github.io/Tutornote-landing/> |

## Use of generative AI

| Item | Tool | Prompt |
|---|---|---|
| Sample report text | TutorNote AI prototype (AI-generated; underlying model/tool not specified) | Sample notes shown on the home page |
| Hero image | OpenAI image generation (`image_gen.text2im`) | See "Hero image prompt" below |
| Logo | OpenAI image generation (`image_gen.text2im`) | See "Logo prompt" below |

### Responsive layout prompt

The following is a summary of the layout instructions used with the AI assistant, rather than a verbatim transcript of the original conversation.

```text
Create a responsive website layout using Bootstrap 5 and CSS Flexbox.

- Display three feature cards in a row on desktop.
- Stack the cards vertically on smaller screens.
- Use Bootstrap grid rows and columns with responsive breakpoints.
- Keep headings and body text readable on mobile screens.
- Use Flexbox to align the lesson-notes and generated-report sections.
- Maintain consistent spacing, alignment and proportions across screen sizes.
```

### Hero image prompt

```text
Create a bright, modern, professional website hero banner
for an AI-powered platform called "TutorNote AI".

The platform helps private tutors quickly write clear,
personalized, and professional parent reports about
their students' learning progress.

DESIGN AND LAYOUT:

Use a clean white background with soft blue and purple
gradient accents, rounded UI elements, and subtle shadows.

LEFT SIDE:
- Brand logo: TutorNote AI with a graduation cap icon.
- Large headline: "Help Tutors Write Parent Reports"
- Highlight "Write Parent Reports" in a blue-purple gradient.
- Subtitle:
  "With TutorNote AI, quickly generate clear,
  personalized, and professional parent reports."

Include three feature highlights with icons:
1. Save Time
2. Highlight Key Insights
3. Communicate with Confidence

Add a prominent gradient CTA button:
"Start Writing Today →"

RIGHT SIDE:
Show a friendly, professional female tutor wearing glasses,
working on a laptop in a bright, comfortable study environment.

Beside her, display a floating AI-generated parent report
interface with the following content:

Title: Parent Report

Summary:
"Samantha has shown excellent progress in reading
and math this term."

Strengths:
- Strong problem-solving skills
- Good class participation
- Consistent effort

Include two interface buttons:
- Edit & Customize
- Download

VISUAL STYLE:
- Modern SaaS landing page aesthetic.
- Professional educational technology branding.
- Blue, purple, navy, and white color palette.
- Friendly and trustworthy atmosphere.
- Soft natural lighting.
- Clean typography and balanced spacing.
- High-quality realistic photography combined
  with polished UI mockups.

FORMAT:
Wide horizontal 16:9 website hero banner.
High resolution, suitable for a professional
AI education SaaS landing page.
```

Generated image: `a_clean_modern_marketing_hero_banner_in_a_light.png`. The website uses the final image saved as `images/hero.png`. If the page displays a cropped version, keep that crop as the deployed `images/hero.png` so the README filename matches the website.

### Logo prompt

```text
Create a sleek, minimalist logo for an AI-powered parent-reporting
platform named "TutorNote AI".

The logo should feature a friendly educational icon incorporating
a graduation cap and an open book. Use smooth, rounded vector
shapes with blue-to-purple gradient colours.

Include the brand name "TutorNote AI" in a clean, professional
typeface. Use dark navy blue for "TutorNote" and vibrant purple
for "AI".

Use a clean horizontal layout with a transparent or white
background. The design should be recognizable, memorable,
friendly and suitable for an educational technology platform.
```

Original generated file: `a_clean_modern_logo_design_on_a_white_background.png`.
The website uses the final logo asset saved as `images/logo.png`.

## Credits

Bootstrap 5.3.9 (MIT licence). Fonts: Bricolage Grotesque, Atkinson Hyperlegible
and Kalam (SIL Open Font License). Licence files are in `vendor/` and `fonts/`.

All student, parent and tutor names are fictional.
