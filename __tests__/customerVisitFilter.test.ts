import { describe, it, expect } from "vitest";
import { matchesCustomerVisitFilter, CustomerVisitFilter } from "@/lib/customerUtils";
import { Customer } from "@/types";

const makeCustomer = (visits: number, gender: Customer["gender"] = "female"): Customer => ({
  id: `c-${visits}-${gender}`,
  name: `Client ${visits}`,
  phone: "9876543210",
  gender,
  total_visits: visits,
  total_spent: visits * 500,
});

describe("matchesCustomerVisitFilter", () => {
  const sample = [
    makeCustomer(0, "unspecified"),
    makeCustomer(1, "female"),
    makeCustomer(2, "male"),
    makeCustomer(4, "female"),
    makeCustomer(5, "male"),
  ];

  const filterWith = (filter: CustomerVisitFilter, customMin?: number) =>
    sample.filter((c) => matchesCustomerVisitFilter(c, filter, customMin)).map((c) => c.total_visits);

  it("matches all visits when set to all", () => {
    expect(filterWith("all")).toEqual([0, 1, 2, 4, 5]);
  });

  it("matches exact 0 and 1 visits", () => {
    expect(filterWith("0")).toEqual([0]);
    expect(filterWith("1")).toEqual([1]);
  });

  it("matches repeat (2+), 3+, and VIP (5+) visit thresholds", () => {
    expect(filterWith("2+")).toEqual([2, 4, 5]);
    expect(filterWith("3+")).toEqual([4, 5]);
    expect(filterWith("5+")).toEqual([5]);
  });

  it("matches custom minimum visits threshold", () => {
    expect(filterWith("custom", 3)).toEqual([4, 5]);
    expect(filterWith("custom", 0)).toEqual([0, 1, 2, 4, 5]);
  });

  it("combines cleanly with gender filter", () => {
    const femaleRepeat = sample.filter(
      (c) => (c.gender || "unspecified") === "female" && matchesCustomerVisitFilter(c, "2+")
    );
    expect(femaleRepeat.map((c) => c.total_visits)).toEqual([4]);
  });
});
