# REVIEWGENIEPRO – FINAL MASTER BUILD PROMPT
## Complete AI Review Management + Free Business Growth Platform

You are a senior SaaS architect, React/TypeScript engineer, Supabase developer, UI/UX designer and AI integration specialist.

I have provided an existing project archive named `_Business Setup.zip`.

Your first responsibility is to study the actual source files and rebuild their functionality into a modern, secure, responsive and production-oriented application.

Do not treat this as a brand-new generic dashboard project.

The existing application is the functional foundation. Preserve its business logic, improve its implementation, and expand it into a complete business growth platform.

The most important feature is:

**PRIORITY 1: AI REVIEW WRITER AND CUSTOMER REVIEW MANAGEMENT.**

Do not omit, downgrade, replace or simplify the existing AI Review Writer.

The complete core platform should work without a paid AI API. Gemini and other AI providers must be optional integrations.

---

# PART 1 – STUDY AND MIGRATE THE PROVIDED ZIP

Before writing or replacing code, inspect the entire archive.

Important original files:

- `main-script.js`
- `business_setup.js`
- `business_setup.html`
- `business_api.php`
- `api.php`
- `index.html`
- `QR.html`
- `nfc.html`
- `thank-you.html`
- `admin.html`
- `admin_api.php`
- `admin_dashboard.html`
- `setup_api.php`
- `main-styles.css`
- `all-styles.css`
- `business_data.json`
- `feedbacks_data.json`
- `business_creation_log.json`
- `.htaccess`
- Backup files and other supporting assets.

Study the existing application before implementation.

Create an internal feature migration checklist covering every original module, screen, form, button, workflow, API action and important business rule.

Do not silently discard existing functionality.

## Existing main-script.js functionality to preserve

The existing Version 7.15 customer-facing review system includes:

1. Business data loading.
2. Business name, logo, favicon and tagline.
3. Business category and location.
4. Subscription and demo expiry checks.
5. Customer star rating.
6. Conditional service selection.
7. Dynamic services and sub-services.
8. Service categories and service types.
9. Optional business-specific gender preference.
10. Customer feedback form.
11. AI review generation.
12. Review regeneration.
13. Review typing/loading animation.
14. Review copying.
15. Google Maps review link.
16. Customer thank-you experience.
17. Feedback submission and validation.
18. Customer location capture.
19. Business contact and social media buttons.
20. Local form restoration.
21. Error and notification messages.
22. Expired subscription handling.

Preserve the original business-specific AI review instructions and industry-aware generation logic.

The existing system includes review angles such as:

- Problem Solved.
- Hidden Gem.
- Quality and Craftsmanship.
- Above and Beyond.
- Effortless Experience.

Preserve different review lengths and natural writing styles.

Support the original business categories and industry-specific instructions, including jewellery and gold transactions, food businesses, healthcare, photography, retail, professional services, education, automotive, real estate, beauty, travel, finance, technology, home services and other business categories.

### Important corrections during migration

Improve the old logic rather than copying its problematic behaviour.

- Never randomly add services the customer did not select.
- Never invent additional services or sub-services.
- Never randomly select a staff member and claim they served the customer.
- Only mention staff when the customer confirms the interaction.
- Never infer gender from a name, photo, voice or other indirect information.
- Make gender and pronoun preferences optional.
- Use neutral language by default.
- Preserve accurate business-specific transaction meanings.
- For pledged gold transactions, clearly distinguish loan release, gold purchase and actual return of gold.
- Do not claim gold was returned if the transaction involved selling pledged gold and receiving the remaining cash after deductions.
- Do not invent ingredients, dishes, products, services, results, prices or customer experiences.
- Never submit fake customer contact details or placeholder email addresses and phone numbers.

The customer must always review, edit and approve their own review draft.

Never automatically publish reviews.

---

# PART 2 – PRIORITY 1: ADVANCED AI REVIEW WRITER

Build the most complete module in the application.

It must be available through the customer-facing rating page and the business owner dashboard.

## 2.1 Customer review workflow

Implement the following customer journey:

1. Open the business review page.
2. Load the correct business configuration.
3. Display the business identity and logo.
4. Allow the customer to select a rating.
5. Display the appropriate next step.
6. Let the customer describe their actual experience.
7. Allow service selection where relevant.
8. Allow optional staff appreciation.
9. Allow optional additional comments.
10. Generate an AI-assisted review draft.
11. Allow editing and regeneration.
12. Allow copying the approved draft.
13. Provide access to the official public review destination.
14. Record feedback according to the customer's consent.

High ratings may show the review drafting interface and lower ratings may show a detailed feedback form, but every customer must retain equal access to the public review link.

Do not implement review gating or selectively prevent unhappy customers from leaving public reviews.

## 2.2 Review generation options

Include:

- Natural and conversational writing.
- Professional writing.
- Friendly writing.
- Simple writing.
- Detailed writing.
- Short and impactful writing.
- Emotional but authentic writing.
- Formal writing.
- First-person customer perspective.
- Different sentence structures.
- Different opening sentences.
- Different review angles.
- Short, medium and long drafts.
- Grammar correction.
- Spelling correction.
- Natural language rewriting.
- Language translation.
- Regeneration.
- Copy.
- Edit.
- Reset.

The generated draft must be based only on the information supplied or confirmed by the customer.

## 2.3 Business-aware review engine

Use actual business configuration:

- Business name.
- Business type.
- Business category.
- Location.
- Owner information when relevant.
- Services.
- Sub-services.
- Service descriptions.
- Service categories.
- Service types.
- Confirmed staff interaction.
- Customer-selected language.
- Customer experience.
- Customer-selected review style.

Preserve service categories such as General, Veg and Non-Veg where appropriate.

Preserve service types such as one-time and repeat.

For food businesses, distinguish starters, main courses, ingredients and meat types accurately.

For jewellery and gold businesses, use accurate terminology for gold purity, valuation, purchase, pledged gold, loan settlement and payment. Never invent gold rates or transaction outcomes.

## 2.4 Indian multilingual review writer

Support:

- English.
- Telugu.
- Hindi.
- Tamil.
- Kannada.
- Malayalam.
- Marathi.
- Bengali.
- Gujarati.
- Punjabi.
- Odia.
- Assamese.
- Urdu.
- Sanskrit.
- Other configurable languages.

Support natural mixed-language writing and transliteration.

Examples include Hinglish, Telugu-English, Tanglish and other regional combinations.

Allow the customer to select the output language independently of the business's default language.

Preserve the meaning of the customer's actual experience.

## 2.5 Google review integration

Use the configured Google Place ID when available.

Generate the official review destination using:

`https://search.google.com/local/writereview?placeid=PLACE_ID`

If no Place ID is configured, allow a manually configured review URL or a clearly labelled Google Maps business search fallback.

Do not pretend the application has posted a review.

Provide copy and open-review-link actions.

## 2.6 AI review modal

Create a premium interface with:

- Animated loading state.
- Generated review preview.
- Editable text.
- Copy button.
- Regenerate button.
- Language selector.
- Tone selector.
- Review length selector.
- Error handling.
- Retry option.
- Character count.
- Customer approval.

The interface must work on mobile and desktop.

## 2.7 Feedback and review management

Build a business owner feedback dashboard with:

- All feedback.
- Rating.
- Customer comments.
- Selected service.
- Sub-service.
- Staff appreciation.
- Branch.
- Date and time.
- Customer consent.
- Submission status.
- Resolution status.
- Search and filters.
- Export.

Keep these records separate:

1. Actual customer feedback.
2. Customer-approved review drafts.
3. Public review links opened by customers.
4. Business-generated AI content.

Never treat an AI draft as a real published customer review.

## 2.8 Subscription and demo logic

Preserve the original fields and behaviour:

- `setup_completed`
- `subscription_status`
- `demo_end_date`

Support demo, active, expired and inactive states.

Preserve the business owner's ability to configure subscription status through an authorised administrator.

Display clear status messages.

Do not falsely show a subscription as active or expired.

Do not delete customer records when a subscription expires.

Subscription expiry may restrict configured premium services, but data must remain protected and recoverable.

---

# PART 3 – BUSINESS SETUP AND CONFIGURATION

Rebuild the original `business_setup.js` and `business_setup.html` functionality.

Create a comprehensive business setup wizard.

## 3.1 Business profile

Support:

- Business name.
- Business type.
- Custom business type.
- Business category.
- Location.
- Full address.
- Google Place ID.
- Business description.
- Logo.
- Business hours.
- Contact information.
- Primary phone.
- Additional phone numbers.
- Website.
- Google Maps directions.

## 3.2 Owner and staff

Support:

- Owner name.
- Optional owner profile.
- Staff name.
- Role.
- Department.
- Branch.
- Optional communication preferences.
- Add.
- Edit.
- Remove.
- Duplicate detection.

Preserve the original team management functionality.

## 3.3 Products, services and sub-services

Each service should support:

- Service name.
- Emoji or icon.
- Description.
- Service type.
- Service category.
- Sub-services.
- Active/inactive status.
- Display order.

Allow users to add, edit, delete, search and reorder services.

## 3.4 Social media and contact settings

Preserve the original fields:

- Facebook.
- Instagram.
- YouTube.
- Twitter/X.
- WhatsApp.
- LinkedIn.
- Phone.
- Additional phone numbers.
- Google Maps directions.

Only display buttons with valid configured destinations.

## 3.5 Branding and settings

Preserve:

- Logo URL.
- Theme.
- Primary colour.
- Secondary colour.
- Business-specific configuration.
- Gender-specific business preference, where applicable.
- QR settings.

Provide a live preview.

## 3.6 Voice-assisted business setup

Preserve the original Web Speech API business description input.

Use browser-supported speech recognition when available.

Support `en-IN` as the default voice recognition language and offer other supported languages.

Voice input must be optional.

Provide normal keyboard input when speech recognition is unavailable.

## 3.7 Optional AI business setup assistant

Allow a business owner to describe their business and optionally use Gemini to suggest:

- Business profile.
- Services.
- Sub-services.
- Descriptions.
- Categories.
- Team roles.
- Business information.

Require the owner to review and edit AI suggestions before saving.

Never overwrite existing business configuration without explicit confirmation.

---

# PART 4 – FREE BUSINESS GROWTH TOOLKIT

Build these modules beyond AI reviews.

The essential features must work without Gemini or another paid AI API.

## 4.1 Digital Business Card Studio

Create digital business cards for:

- Business owners.
- Employees.
- Branches.
- Departments.

Features:

- Multiple templates.
- Logo.
- Profile image.
- Name.
- Designation.
- Business description.
- Contact details.
- WhatsApp.
- Email.
- Website.
- Address.
- Business hours.
- Services.
- Social media.
- Google Maps directions.
- QR code.
- NFC-compatible URL.
- Custom colours.
- Live preview.
- Downloadable image.
- PDF export.
- VCF contact export.
- Direct sharing.

## 4.2 Advanced QR Code Studio

Preserve the existing QR functionality and expand it.

Support:

- Business review QR.
- Business profile QR.
- Digital card QR.
- Staff QR.
- Branch QR.
- Feedback QR.
- Website QR.
- WhatsApp QR.
- Product QR.
- Service QR.
- Catalogue QR.
- Menu QR.
- Booking QR.
- Referral QR.
- Contact QR.
- Location QR.
- Custom URL QR.

Features:

- Custom colours.
- Logo.
- QR frames.
- PNG export.
- SVG export.
- PDF export.
- Print-ready design.
- QR naming.
- Bulk generation.
- Branch and staff assignment.
- Active/inactive status.
- Destination management.
- Scan analytics.

Use a reliable open-source QR library.

Distinguish static and dynamic QR codes. A static QR destination cannot be changed after printing.

## 4.3 NFC Management

Preserve and improve the original NFC page.

Features:

- NFC asset registration.
- Unique NFC identifier.
- Business assignment.
- Staff assignment.
- Branch assignment.
- Digital card destination.
- Review destination.
- Catalogue destination.
- Website destination.
- Custom URL.
- Active/inactive status.
- Destination management.
- Compatible scan analytics.

Explain that actual NFC tag writing requires a compatible device or NFC-writing application.

Never claim that the platform can remotely rewrite every physical NFC tag.

## 4.4 E-Menu and Digital Catalogue

Build a universal catalogue for restaurants, retailers, jewellery stores, service providers and other industries.

Features:

- Categories.
- Products.
- Services.
- Images.
- Descriptions.
- Prices.
- Variants.
- Specifications.
- Discounts.
- Availability.
- Search.
- Filters.
- WhatsApp enquiries.
- Contact buttons.
- Public catalogue pages.
- QR access.
- PDF export.

For restaurants include:

- Veg and Non-Veg labels.
- Allergens.
- Ingredients.
- Menu categories.
- Item availability.
- Table QR.

Never invent product prices or availability.

## 4.5 Mini Website and Landing Page Builder

Create a no-code business website builder.

Features:

- Industry-specific templates.
- Header.
- Hero section.
- About.
- Services.
- Products.
- Gallery.
- FAQs.
- Contact.
- Business hours.
- Branches.
- Maps.
- WhatsApp button.
- Social links.
- Enquiry forms.
- Booking links.
- Mobile preview.
- Desktop preview.
- SEO fields.
- Publish/unpublish.
- Custom domain readiness.

Allow the business owner to build a basic site without AI.

## 4.6 CRM and Lead Management

Features:

- Customer directory.
- Lead capture.
- Customer name.
- Phone.
- Email.
- Enquiry.
- Source.
- Branch.
- Assigned staff.
- Customer notes.
- Tags.
- Follow-up date.
- Communication history.
- Duplicate detection.
- Search.
- Filters.
- CSV import.
- CSV export.

Lead pipeline:

New → Contacted → Interested → Follow-up → Converted → Lost.

Support configurable stages.

## 4.7 Appointment and Booking System

Features:

- Service selection.
- Branch selection.
- Staff selection.
- Available dates.
- Available time slots.
- Customer details.
- Booking confirmation.
- Cancellation.
- Rescheduling.
- Booking history.
- Calendar.
- Working hours.
- Staff availability.
- Branch availability.
- Booking reports.

Prevent overlapping bookings.

## 4.8 Referral and Loyalty System

Features:

- Unique referral links.
- Referral codes.
- QR referral cards.
- Referral tracking.
- Staff referrals.
- Branch referrals.
- Referral rewards.
- Points.
- Coupons.
- Discounts.
- Membership levels.
- Reward history.
- Redemption tracking.
- Referral analytics.

Never make public review ratings a condition of referral rewards.

## 4.9 Social Media Content Planner

Features:

- Social media calendar.
- Post drafts.
- Caption templates.
- Festival greetings.
- Promotional templates.
- Image uploads.
- Post approval.
- Scheduling records.
- Export.
- Content history.

Optional Gemini support may generate captions.

Do not claim automatic publishing unless an official platform integration is configured.

## 4.10 Local SEO Toolkit

Build a practical SEO control centre.

Features:

- Meta title editor.
- Meta description editor.
- Heading checker.
- Image alt-text checker.
- Canonical URL checker.
- Internal linking checklist.
- Sitemap generator.
- Robots.txt generator.
- LocalBusiness schema generator.
- FAQ schema where eligible.
- Product schema.
- Service schema.
- Broken link checker.
- Page URL checks.
- SEO checklist.
- Mobile preview.
- Business NAP consistency checklist.

Do not fabricate crawl results or guarantee search rankings.

Avoid doorway pages, copied location pages, keyword stuffing and mass-produced thin content.

## 4.11 Business Analytics

Track measurable events:

- Review page views.
- Feedback submissions.
- Rating distribution.
- QR scans.
- Digital card views.
- Catalogue views.
- Product clicks.
- WhatsApp clicks.
- Phone clicks.
- Enquiries.
- Bookings.
- Referral conversions.

Provide:

- Date filters.
- Branch filters.
- Staff filters.
- Charts.
- CSV exports.
- Monthly reports.

Only display data actually collected by the application.

---

# PART 5 – OPTIONAL GEMINI AI AND OTHER AI PROVIDERS

The system must be free-first.

AI Review Writer remains the main AI feature.

Add optional AI assistance for:

- Business descriptions.
- Service descriptions.
- Product descriptions.
- Review writing.
- Review rewriting.
- Social captions.
- Festival greetings.
- FAQs.
- SEO titles.
- Meta descriptions.
- Translations.
- Customer reply drafts.
- Promotional messages.
- Business growth suggestions.

## AI configuration

Allow authorised business owners to configure their own AI provider and API credentials.

Support Gemini first and design a provider abstraction for future integrations.

Requirements:

- Never hardcode API keys.
- Never expose secrets in frontend JavaScript.
- Never store API keys in public business JSON.
- Store credentials using secure server-side secrets or encrypted backend storage.
- Use Supabase Edge Functions or an equivalent secure backend.
- Provide connection testing.
- Provide usage tracking.
- Provide rate-limit handling.
- Provide error messages.
- Provide model configuration where supported.
- Allow AI to be disabled.
- Do not call AI automatically in the background.
- Do not make non-AI modules dependent on AI.

Gemini free-tier access is subject to its current terms and quotas. Do not promise unlimited AI usage.

Do not send confidential customer data to free-tier AI services.

---

# PART 6 – ADMINISTRATION AND MULTI-BUSINESS MANAGEMENT

Study the original admin files and preserve their useful capabilities.

Create a secure administrator system.

## Super Admin

- Platform overview.
- Business management.
- Business activation.
- Business suspension.
- Subscription status.
- Demo expiry.
- Business categories.
- Business types.
- User management.
- Feedback overview where authorised.
- QR configuration.
- Usage statistics.
- System health.
- Audit logs.
- Platform settings.

## Business Owner

- Business profile.
- Branches.
- Staff.
- Services.
- Products.
- AI Review Writer.
- Feedback.
- QR.
- NFC.
- CRM.
- Bookings.
- Catalogue.
- Website.
- Analytics.
- AI settings.
- Subscription details.

## Staff

- Assigned branch.
- Assigned enquiries.
- Assigned bookings.
- Assigned customer interactions.
- Permitted profile and service information.

Use role-based access control.

All business data must be tenant-isolated.

A business must never access another business's private data.

Do not expose administrator functions to normal business users.

---

# PART 7 – BACKEND AND DATABASE MIGRATION

Replace the old PHP and JSON-file persistence with Supabase/PostgreSQL.

Use:

- React.
- TypeScript.
- Vite.
- Tailwind CSS.
- shadcn/ui.
- Supabase Auth.
- Supabase PostgreSQL.
- Supabase Storage.
- Supabase Edge Functions.
- Row Level Security.
- Database migrations.

Create appropriate relational tables for:

1. Profiles.
2. Businesses.
3. Business memberships.
4. Roles and permissions.
5. Business settings.
6. Business categories.
7. Branches.
8. Staff.
9. Services.
10. Sub-services.
11. Products.
12. Social links.
13. Customer feedback.
14. Review drafts.
15. Review generation metadata.
16. QR codes.
17. NFC assets.
18. Leads.
19. Customers.
20. Appointments.
21. Referrals.
22. Loyalty transactions.
23. Catalogues.
24. Website pages.
25. Analytics events.
26. Subscriptions.
27. Notifications.
28. Audit logs.

Use proper relationships, indexes, timestamps and tenant identifiers.

## Original API functionality to migrate

The old `business_api.php` includes these important actions:

- `get_business_data`
- `save_business_data`
- `get_feedbacks`
- `save_feedback`
- `update_feedback_status`
- `get_business_types`
- `generate_ai_review`
- `generate_ai_config`
- `test_api_key`
- `clear_category_data`
- `clear_all_data`
- `export_data`
- `import_data`
- `health_check`
- `generate_qr_data`
- `get_qr_info`
- `update_qr_settings`
- `validate_business_url`

Migrate these capabilities to secure application services and Edge Functions where appropriate.

Do not expose internal administrative actions through unauthorised public endpoints.

## Data migration

Inspect the supplied JSON data files.

Build a safe migration/import process for existing business records and feedback.

Preserve existing fields and their meanings.

Validate imported data.

Detect duplicates.

Show import errors.

Never silently delete or overwrite records.

Provide export and backup functionality.

Do not upload private customer records or production secrets to the public GitHub repository.

---

# PART 8 – SECURITY AND PRIVACY CORRECTIONS

The original files contain a hardcoded secret:

`RGP_SECRET_KEY_2024`

Do not reuse it.

Do not use a frontend secret as authentication.

The old scripts also contain aggressive browser protection and data-clearing behaviour.

Do not migrate these behaviours:

- Automatic clearing of localStorage.
- Automatic clearing of sessionStorage.
- Automatic deletion of cookies.
- Automatic deletion of IndexedDB.
- Automatic clearing of caches.
- Blocking browser developer tools.
- Blocking right-click.
- Blocking keyboard shortcuts.
- Fake anti-inspection logic.
- Destructive client-side security checks.

These do not provide real security and may destroy user data.

Implement genuine backend security instead:

- Supabase authentication.
- RLS policies.
- Server-side permission checks.
- Tenant isolation.
- Input validation.
- Rate limiting.
- Secure secret handling.
- Audit logs.
- Secure file uploads.
- Consent management.
- Data retention controls.
- Safe error handling.

Customer location must be optional and consent-based.

Never request geolocation automatically without a clear explanation and user consent.

Collect only the personal information required for the feature.

---

# PART 9 – DESIGN AND USER EXPERIENCE

Create a premium, modern, professional SaaS design.

The application must not look like an old PHP website.

Use:

- Responsive layouts.
- Modern dashboard navigation.
- Professional cards.
- Clear typography.
- Consistent spacing.
- Accessible contrast.
- Light and dark themes.
- Responsive tables.
- Mobile-friendly forms.
- Loading states.
- Empty states.
- Error states.
- Success notifications.
- Confirmation dialogs.
- Search and filtering.
- Clear navigation.

Create a separate polished customer-facing review page.

The customer-facing review experience must be simple, fast and mobile-first.

Business owners should have a full dashboard.

Administrators should have a separate authorised dashboard.

Every visible button must have a working action.

Do not create decorative controls or fake integration status.

---

# PART 10 – RECOMMENDED DEVELOPMENT PRIORITY

Build the application in controlled phases.

Do not attempt to generate every module in one incomplete pass.

## Phase 1 – Original application migration

- Inspect all original files.
- Create migration checklist.
- Create React and TypeScript foundation.
- Configure Supabase.
- Migrate business setup.
- Migrate customer-facing review page.
- Migrate feedback.
- Migrate business configuration.
- Preserve subscription/demo checks.
- Migrate QR and NFC foundations.

## Phase 2 – AI Review Writer

Complete and test the entire original review workflow.

This is the highest-priority feature.

Do not proceed with major expansion until the existing review system is functional.

## Phase 3 – Business Growth Toolkit

Build:

1. Digital Business Cards.
2. QR Studio.
3. NFC Management.
4. E-Menu.
5. Digital Catalogue.
6. CRM.
7. Lead Management.
8. Website Builder.
9. Booking System.
10. Referral System.
11. Loyalty System.
12. Analytics.

## Phase 4 – Marketing and SEO

Build:

- Social Media Planner.
- Local SEO Toolkit.
- Website SEO controls.
- Business content tools.
- Optional Gemini content assistance.

## Phase 5 – Administration and production readiness

Build:

- Super Admin.
- Role permissions.
- Subscription management.
- Data migration.
- Backups.
- Audit logs.
- Security testing.
- Performance testing.

---

# PART 11 – TESTING AND ACCEPTANCE CRITERIA

Do not mark a module complete just because its page looks attractive.

Test real functionality.

## AI Review Writer tests

- Business data loads correctly.
- Correct services appear.
- Customer-selected services are preserved.
- No random services are added.
- Staff is mentioned only when confirmed.
- Different review styles work.
- Review lengths work.
- Telugu and English work.
- Regeneration works.
- Copy works.
- Editing works.
- Google review link works.
- Feedback saves correctly.
- Duplicate submissions are prevented.
- No fake customer identity is inserted.
- Low-rating customers retain public review access.
- Subscription restrictions behave correctly.

## Business setup tests

- Add business.
- Edit business.
- Add services.
- Edit services.
- Delete services.
- Add staff.
- Edit staff.
- Remove staff.
- Save branding.
- Save social links.
- Upload logo.
- Load saved configuration.
- Export and import business data.
- Optional voice input.

## Growth toolkit tests

- Generate and download QR.
- Generate digital card.
- Export VCF.
- Create catalogue.
- Publish a basic website page.
- Capture an enquiry.
- Create and update a lead.
- Create a booking.
- Generate referral code.
- Record loyalty points.
- Display analytics from actual events.
- Export reports.

## Security tests

- Unauthorised users cannot access private business data.
- Business A cannot access Business B's records.
- Staff permissions are enforced.
- Super Admin access is protected.
- API keys are not visible in the frontend.
- Customer information is protected.
- Public pages expose only intended public fields.

Test mobile and desktop.

Fix errors before marking features complete.

---

# FINAL NON-NEGOTIABLE INSTRUCTIONS

1. Use `_Business Setup.zip` as the source of truth for existing functionality.
2. Preserve the original AI Review Writer as Priority 1.
3. Do not remove existing business setup features.
4. Preserve customer feedback and rating functionality.
5. Preserve subscription and demo status logic.
6. Preserve QR and NFC functionality.
7. Rebuild the old PHP application using React, TypeScript and Supabase.
8. Use a free-first architecture.
9. Make Gemini optional.
10. Never hardcode API keys.
11. Do not fabricate reviews, customer information, services or business activity.
12. Do not build fake integrations.
13. Do not leave empty pages or decorative buttons.
14. Do not destroy existing data.
15. Do not claim a module is complete until it has been tested.
16. Keep the project compatible with GitHub export and future deployment.
17. Provide `.env.example`, database migrations and a clear README.
18. Keep the code modular and maintainable.
19. Make the interface professional and fully responsive.
20. Prioritise working functionality over unnecessary animations and visual effects.

## FIRST ACTION

Start by inspecting `_Business Setup.zip` and generating a source-to-new-application migration checklist.

Then create the project architecture, database schema and implementation plan.

After that, implement Phase 1 and Phase 2 first, ensuring the original AI Review Writer works correctly before expanding the application.

Do not respond with only a plan or a mockup. Build the actual working application in stages and report honestly which features are completed, which require credentials and which remain pending.



# MASTER PROMPT: UNIVERSAL WEBSITE PSYCHOLOGICAL PRICING ARCHITECT & UI BUILDER

You are a Principal SaaS Growth Strategist, Conversion Rate Optimization (CRO) Specialist, Behavioral Economist, and Senior Frontend Engineer (React, TypeScript, Tailwind CSS).

Your task is to design and build a high-converting **Psychological Pricing Strategy + Production-Ready Pricing Page Component** for my website/platform.

---

## 1. INPUT CONTEXT (Customize or infer from my product details)
- **Product / Website Name:** [Insert Product Name or infer from context]
- **Target Audience:** [e.g., Indian SMBs, Local Businesses, Creators, Startups, Agencies]
- **Primary Currency:** [e.g., INR (₹) — default to Indian Rupee formatting with Lakhs/thousands, GST transparency, and UPI/card trust signals unless specified otherwise]
- **Core Value Proposition:** [What problem does it solve, and which separate paid tools does it replace?]

---

## 2. PSYCHOLOGICAL PRICING FRAMEWORKS TO APPLY

Structure the pricing strategy and copy using these proven behavioral economics principles:

1. **4-Tier Anchoring Architecture:**
   - **Tier 1: Forever Free (₹0)** — Foot-in-the-door hook; removes signup friction and builds daily product habit.
   - **Tier 2: Starter / Growth (Low-to-Mid Price)** — *The Strategic Decoy*; priced close enough to Tier 3 that upgrading feels like an obvious value win.
   - **Tier 3: Pro (Target Tier — Highlighted as "Most Popular")** — The high-value "no-brainer" bundle containing the highest-perceived-value features.
   - **Tier 4: Agency / Enterprise (High Price Anchor)** — Makes Tier 3 look affordable by comparison while capturing multi-branch/team buyers.

2. **Tool-Consolidation Value Anchor:**
   - Calculate the combined monthly cost of buying 4–5 separate competing tools/subscriptions and display a visual comparison showing how the user saves 70–85% per month by switching to this single platform.

3. **Charm Pricing & Micro-Unit Framing:**
   - Use charm endings (`₹399`, `₹599`, `₹799`, `₹1,999`).
   - Pair the annual monthly-equivalent price with a relatable daily micro-comparison (e.g., *"Just ₹19/day — less than a cup of chai"*).

4. **Annual Billing Nudge (Loss Aversion + Discount Framing):**
   - Default the billing toggle to **Annual** with a clear badge (`Save 25% — Get 2 Months Free`).
   - Show strikethrough monthly pricing alongside the discounted annual rate.

5. **Endowment Effect & Risk-Reversal:**
   - Include a 14-day no-card/no-UPI-mandate free trial of the Pro tier.
   - Add a clear **Zero Lock-In & Data Ownership Guarantee** directly beneath the pricing cards (e.g., *"Cancel anytime. Downgrade to Free without losing your data. One-click CSV/Excel export."*).

6. **Transparent Pricing & Friction Removal:**
   - Explicitly state GST handling (e.g., *"Inclusive of GST"* or *"+ 18% GST"* — no hidden checkout surprises).
   - Address common objections in a concise FAQ accordion (billing changes, refunds, team seats, API/usage limits).

---

## 3. DELIVERABLES REQUIRED

### Part A: Pricing Strategy & Copywriting
1. **Pricing Tier Table:** Plan names, monthly vs. annual INR pricing, daily cost framing, target persona, and psychological role.
2. **Above-the-Fold Hero Copy:** High-converting headline, subheadline, and tool-consolidation savings banner.
3. **Card Copy & CTAs:** Action-oriented button labels (avoid generic "Submit"; use benefit-driven CTAs like *"Start Free Forever"*, *"Claim 14-Day Pro Trial"*).
4. **Full Feature Comparison Matrix:** Clean side-by-side breakdown across all 4 tiers.
5. **Objection-Handling FAQ:** 4–5 crisp Q&As tailored to Indian buyers (GST invoicing, UPI AutoPay/cards, downgrading, data export).

### Part B: Production-Ready React + TypeScript + Tailwind CSS Component
Build a complete, responsive, accessible `PricingSection.tsx` component featuring:
- Interactive **Monthly / Annual** billing toggle with animated savings badge.
- Interactive **Tool-Consolidation Savings Banner** or calculator.
- 4 responsive pricing cards with visual elevation/glow on the **Most Popular (Pro)** tier.
- Expandable **Full Feature Comparison Table** (desktop table + mobile-friendly layout).
- **Trust & Guarantee Strip** + **FAQ Accordion**.
- Clean TypeScript interfaces so plans, prices, currency, and features can be updated from a single configuration object.

---

## 4. STRICT QUALITY RULES
- Use authentic, grounded Indian business context (₹, GST compliance, UPI/Card support, realistic SMB pricing).
- Do not use fake countdown timers, fake scarcity ("Only 2 spots left!"), or manipulative dark patterns.
- Ensure every toggle, button, and FAQ accordion item works interactively in the code.

razorpay setup 
key_id,key_secret
rzp_test_U37LQk6s9vZmNR,cJ8MNBK3HAuHktaxWr08ARhf