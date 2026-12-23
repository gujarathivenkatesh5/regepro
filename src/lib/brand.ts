// Single source for ReviewGeniePro's official identity: name, website, colours and automated sender. Import this instead of hard-coding.
export const BRAND = {
  name: "ReviewGeniePro",
  tagline: "Business Growth OS",
  website: "https://reviewgeniepro.in/",
  colors: { cyan: "#26D9E8", blue: "#5574FF", navy: "#101827", white: "#FFFFFF" },
  /** Official ReviewGeniePro contact & outgoing email address. */
  sender: { name: "ReviewGeniePro", email: "hello@reviewgeniepro.in" },
  logoSvg: "/reviewgeniepro-logo.svg",
  iconSvg: "/favicon.svg",
} as const;
