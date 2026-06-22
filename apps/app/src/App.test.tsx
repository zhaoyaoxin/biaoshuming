import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import App, { CompanyView, MarkdownPreview } from "./App";
import type { User } from "./types";

describe("App", () => {
  it("shows login and real registration entry without a session", () => {
    localStorage.clear();
    render(<App />);
    expect(screen.getByRole("heading", { name: "登录工作台" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "还没有账号？立即注册" })).toBeTruthy();
  });

  it("shows saved company profiles and default state", () => {
    const now = new Date().toISOString();
    const profile = { id: "profile-1", alias: "上海总部", companyName: "测试科技有限公司", creditCode: "91310000TEST000001", legalRepresentative: "张三", address: "上海市测试路 1 号", summary: "这是用于界面测试的完整公司简介内容。", contact: "李经理", phone: "13800000000", createdAt: now, updatedAt: now };
    const user = { id: "user-1", name: "测试用户", email: "test@example.com", credits: 100, companyProfiles: [profile], defaultCompanyProfileId: profile.id, company: profile } as User;
    render(<CompanyView user={user} onSaved={() => undefined} />);
    expect(screen.getByRole("heading", { name: "常用公司资料" })).toBeTruthy();
    expect(screen.getByText("上海总部")).toBeTruthy();
    expect(screen.getByText("默认")).toBeTruthy();
    expect(screen.getByRole("button", { name: "新增公司" })).toBeTruthy();
  });

  it("renders stage markdown as user-facing headings, emphasis and GFM tables", () => {
    render(<MarkdownPreview content={"# 商务标\n\n**重要内容**\n\n| 项目 | 响应 |\n| --- | --- |\n| 工期 | 30天 |"} />);
    expect(screen.getByRole("heading", { name: "商务标" })).toBeTruthy();
    expect(screen.getByText("重要内容").tagName).toBe("STRONG");
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.queryByText("# 商务标")).toBeNull();
  });
});
