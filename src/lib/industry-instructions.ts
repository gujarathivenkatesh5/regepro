// Industry-specific review instructions, copied verbatim from the original app.
export const INDUSTRY_INSTRUCTIONS: Record<string, string> = {
  "photography_videography": "Describe the visual quality, creativity, and how well moments were captured, in plain natural wording that matches the chosen language — never copy-paste buzzwords.",
  "healthcare_wellness": "Describe the care, professionalism, and positive impact on health or well-being, in plain natural wording that matches the chosen language.",
  "food_beverage": "Describe the food quality, taste, freshness, atmosphere, and service speed in plain natural wording that matches the chosen language.\n**IMPORTANT FOOD & MENU ACCURACY RULES:**\n- Clearly distinguish between starters/appetizers, main courses, sides, drinks, and desserts — never confuse one course for another.\n- When describing specific dishes, use the exact dish or protein/dietary names the customer picked rather than vague labels. Never introduce meats, ingredients, or allergens that were not selected.\n- Never pair sweet dessert toppings (like caramel or sweet nuts) with savory dishes, and avoid mentioning seasonal items or flavors unless they were actually part of the selected items.",
  "retail_ecommerce": "Describe the quality of the product, ease of shopping, and customer service, in plain natural wording that matches the chosen language.",
  "business_professional_services": "Describe the professionalism, expertise, and helpfulness of the service, in plain natural wording that matches the chosen language.",
  "education_coaching": "Describe the learning experience, clarity of instruction, and positive outcome, in plain natural wording that matches the chosen language.",
  "automotive": "Describe the efficiency, reliability, and quality of the repair or service, in plain natural wording that matches the chosen language.",
  "jewelry_accessories": "**Jewelry & Precious Metals Specifics:**\n- Emphasize craftsmanship, trust, clarity of process, and fair handling.\n- Only if the selected service actually involves pledged gold or a loan release, match that exact transaction accurately and never mix them up:\n  - Loan release: the customer paid off the loan and interest and **got their own item back**.\n  - Pledged-gold purchase / buyout: the business bought the pledged item; the customer received the **remaining cash after deductions**, and the **item was NOT returned**.\n  - Standard retail purchase: the customer bought jewelry or accessories directly.\n- If the transaction type is unclear, describe the experience without claiming any outcome.\n- Never invent rates, purity, weights, amounts, deductions, or results that the customer did not provide.\n- Mention family members or sentimental value only if the customer mentioned them.",
  "real_estate_construction": "Describe the professionalism, effectiveness in finding or building, and communication, in plain natural wording matching the chosen language.",
  "beauty_personal_care": "Describe the care, comfort, and results of the treatment, in plain natural wording matching the chosen language.",
  "events_entertainment": "Describe the experience, atmosphere, and enjoyment, in plain natural wording matching the chosen language.",
  "manufacturing_industrial": "Describe the reliability, quality of materials or output, and efficiency, in plain natural wording matching the chosen language.",
  "travel_tourism": "Describe the overall experience, helpfulness in planning, and enjoyment of the trip or tour, in plain natural wording matching the chosen language.",
  "finance_banking": "Describe the clarity of advice, trustworthiness, and helpfulness with financial matters, in plain natural wording matching the chosen language.",
  "technology_communication": "Describe the innovation, ease of use, and effectiveness of their solutions or products, in plain natural wording matching the chosen language.",
  "media_printing_advertising": "Describe the creativity, impact, and effectiveness of their work, in plain natural wording matching the chosen language.",
  "building_materials_hardware": "Describe the quality of materials, variety, and helpfulness of staff, in plain natural wording matching the chosen language.",
  "publishing_stationery": "Describe the quality of content or products, design, and usability, in plain natural wording matching the chosen language.",
  "fashion_lifestyle": "Describe the style, quality of clothing or accessories, and overall shopping experience, in plain natural wording matching the chosen language.",
  "pets_agriculture_nature": "Describe the care for animals or plants, knowledge, and positive impact, in plain natural wording matching the chosen language.",
  "rentals_leasing": "Describe the ease of the rental process, condition of items, and value, in plain natural wording matching the chosen language.",
  "legal_notary_compliance": "Describe the legal expertise, clear communication, and outcome, in plain natural wording matching the chosen language.",
  "home_services_repairs": "Describe the efficiency, cleanliness, and effectiveness of the service, in plain natural wording matching the chosen language.",
  "religious_astrological_spiritual": "Describe the guidance, peace, and positive impact received, in plain natural wording matching the chosen language.",
  "government_public_services": "Describe the efficiency, helpfulness, and accessibility of the service, in plain natural wording matching the chosen language.",
  "farming_rural_agritech": "Describe the innovation, sustainability practices, and quality of produce or solutions, in plain natural wording matching the chosen language.",
  "chemical_pharma_distribution": "Describe the reliability of supply, quality control, and timely delivery, in plain natural wording matching the chosen language.",
  "custom": "Describe what made the service or product unique and excellent, focusing on personalized aspects."
};

export const DEFAULT_INDUSTRY_INSTRUCTION = "Describe the overall quality of the service/product and the positive experience.";
