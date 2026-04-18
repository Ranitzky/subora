import type { SimpleIcon } from "simple-icons";
import {
  siApple,
  siDiscord,
  siFigma,
  siGithub,
  siGoogle,
  siNetflix,
  siNotion,
  siPaypal,
  siSpotify,
  siStripe,
  siVisa,
  siWise,
  siYoutube
} from "simple-icons";

function normalizeServiceName(serviceName: string) {
  return serviceName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function matchesKeyword(serviceName: string, keyword: string) {
  const normalizedKeyword = normalizeServiceName(keyword);

  if (!normalizedKeyword) {
    return false;
  }

  return ` ${serviceName} `.includes(` ${normalizedKeyword} `);
}

const SERVICE_ICON_RULES: Array<{
  icon: SimpleIcon;
  keywords: string[];
}> = [
  { icon: siNetflix, keywords: ["netflix"] },
  { icon: siSpotify, keywords: ["spotify"] },
  { icon: siFigma, keywords: ["figma"] },
  { icon: siGithub, keywords: ["github"] },
  { icon: siYoutube, keywords: ["youtube", "youtube premium", "youtube music", "youtube tv"] },
  { icon: siNotion, keywords: ["notion"] },
  { icon: siDiscord, keywords: ["discord"] },
  { icon: siPaypal, keywords: ["paypal"] },
  { icon: siStripe, keywords: ["stripe"] },
  { icon: siWise, keywords: ["wise"] },
  { icon: siVisa, keywords: ["visa"] },
  { icon: siGoogle, keywords: ["google", "google workspace", "google one"] },
  { icon: siApple, keywords: ["apple", "apple one", "apple music", "apple tv", "apple tv+", "apple arcade"] }
];

export function getServiceIcon(serviceName?: string | null) {
  if (!serviceName) {
    return null;
  }

  const normalizedServiceName = normalizeServiceName(serviceName);

  return (
    SERVICE_ICON_RULES.find((rule) =>
      rule.keywords.some((keyword) => matchesKeyword(normalizedServiceName, keyword))
    )?.icon ?? null
  );
}
