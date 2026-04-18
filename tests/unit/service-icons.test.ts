import { getServiceIcon } from "@/lib/service-icons";

describe("getServiceIcon", () => {
  it("returns a matching brand icon for known services", () => {
    expect(getServiceIcon("Netflix")?.slug).toBe("netflix");
    expect(getServiceIcon("GitHub Copilot")?.slug).toBe("github");
    expect(getServiceIcon("YouTube Premium")?.slug).toBe("youtube");
    expect(getServiceIcon("Apple TV+")?.slug).toBe("apple");
    expect(getServiceIcon("Wise Business")?.slug).toBe("wise");
  });

  it("returns null for services without a mapping", () => {
    expect(getServiceIcon("Adobe CC")).toBeNull();
    expect(getServiceIcon("Televisa")).toBeNull();
    expect(getServiceIcon("")).toBeNull();
    expect(getServiceIcon(undefined)).toBeNull();
  });
});
