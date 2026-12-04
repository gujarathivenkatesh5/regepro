import { describe, expect, it } from "vitest";
import { buildCombinations, parseKeywordLines, parsePlaces, withoutExisting } from "@/lib/keyword-combos";

describe("keyword combinations", () => {
  it("builds service + place and near-me keywords", () => {
    const places = parsePlaces("Kurnool\nNandyal, district\n518001");
    expect(places).toEqual([{ name: "Kurnool", type: "city" }, { name: "Nandyal", type: "district" }, { name: "518001", type: "pin" }]);
    const c = buildCombinations(["Gold buyers"], places, true).map((x) => x.keyword);
    expect(c).toEqual(["Gold buyers in Kurnool", "Gold buyers in Nandyal", "Gold buyers 518001", "Gold buyers near me"]);
  });
  it("skips keywords already saved, ignoring case and spaces", () => {
    const c = buildCombinations(["Gold buyers"], [{ name: "Adoni", type: "town" }, { name: "Dhone", type: "town" }], false);
    expect(withoutExisting(c, [{ keyword: "gold  buyers in adoni", location: "ADONI" }]).map((x) => x.location)).toEqual(["Dhone"]);
  });
  it("imports one keyword per line with optional place, without duplicates", () => {
    expect(parseKeywordLines("ac repair, Kurnool\n\nAC Repair, kurnool\nac service")).toEqual([{ keyword: "ac repair", location: "Kurnool" }, { keyword: "ac service", location: "" }]);
  });
});
