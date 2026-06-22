import { describe, expect, it } from "vitest";
import { addCompanyProfile, companyProfileSchema, deleteCompanyProfile, setDefaultCompanyProfile, updateCompanyProfile } from "./company-profiles.js";
import type { User } from "./types.js";

function makeUser(id: string): User {
  return { id, name: id, email: `${id}@example.com`, passwordHash: "test", credits: 0, companyProfiles: [], createdAt: new Date().toISOString() };
}

const facts = {
  companyName: "测试数字科技有限公司",
  creditCode: "91310000TEST000001",
  legalRepresentative: "张三",
  address: "上海市浦东新区测试路 1 号",
  summary: "用于验证常用公司资料保存与项目复用的完整公司简介。",
  contact: "李经理",
  phone: "13800000000"
};

describe("company profiles", () => {
  it("saves, switches, updates and falls back to another profile", () => {
    const user = makeUser("user-a");
    const first = addCompanyProfile(user, { alias: "上海总部", ...facts });
    const second = addCompanyProfile(user, { alias: "北京分公司", ...facts, companyName: "测试数字科技北京有限公司" });

    expect(user.defaultCompanyProfileId).toBe(first.id);
    expect(user.company?.companyName).toBe(facts.companyName);
    setDefaultCompanyProfile(user, second.id);
    expect(user.company?.companyName).toBe("测试数字科技北京有限公司");

    updateCompanyProfile(user, second.id, { alias: "北京交付中心", ...facts, companyName: "测试数字科技北京交付有限公司" });
    expect(user.company?.companyName).toBe("测试数字科技北京交付有限公司");
    expect(deleteCompanyProfile(user, second.id)).toBe(true);
    expect(user.defaultCompanyProfileId).toBe(first.id);
  });

  it("does not resolve a profile stored under another user", () => {
    const owner = makeUser("owner");
    const stranger = makeUser("stranger");
    const profile = addCompanyProfile(owner, { alias: "总部公司", ...facts });
    expect(setDefaultCompanyProfile(stranger, profile.id)).toBeUndefined();
    expect(stranger.company).toBeUndefined();
  });

  it("rejects incomplete company facts", () => {
    expect(companyProfileSchema.safeParse({ alias: "A" }).success).toBe(false);
  });
});
