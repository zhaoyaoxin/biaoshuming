import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { CompanyProfile, SavedCompanyProfile, User } from "./types.js";

export const companyProfileSchema = z.object({
  alias: z.string().trim().min(2).max(40),
  companyName: z.string().trim().min(2).max(120),
  creditCode: z.string().trim().min(8).max(40),
  legalRepresentative: z.string().trim().min(2).max(80),
  address: z.string().trim().min(4).max(300),
  summary: z.string().trim().min(10).max(5_000),
  contact: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(6).max(40)
});

export type CompanyProfileInput = z.infer<typeof companyProfileSchema>;

export function profileFacts(profile: SavedCompanyProfile): CompanyProfile {
  const { id: _id, alias: _alias, createdAt: _createdAt, updatedAt: _updatedAt, ...facts } = profile;
  return facts;
}

export function addCompanyProfile(user: User, input: CompanyProfileInput): SavedCompanyProfile {
  const now = new Date().toISOString();
  const profile: SavedCompanyProfile = { id: randomUUID(), ...input, createdAt: now, updatedAt: now };
  user.companyProfiles.push(profile);
  if (!user.defaultCompanyProfileId) setDefaultCompanyProfile(user, profile.id);
  return profile;
}

export function updateCompanyProfile(user: User, profileId: string, input: CompanyProfileInput): SavedCompanyProfile | undefined {
  const profile = user.companyProfiles.find((item) => item.id === profileId);
  if (!profile) return undefined;
  Object.assign(profile, input, { updatedAt: new Date().toISOString() });
  if (user.defaultCompanyProfileId === profile.id) user.company = profileFacts(profile);
  return profile;
}

export function setDefaultCompanyProfile(user: User, profileId: string): SavedCompanyProfile | undefined {
  const profile = user.companyProfiles.find((item) => item.id === profileId);
  if (!profile) return undefined;
  user.defaultCompanyProfileId = profile.id;
  user.company = profileFacts(profile);
  return profile;
}

export function deleteCompanyProfile(user: User, profileId: string): boolean {
  const index = user.companyProfiles.findIndex((item) => item.id === profileId);
  if (index < 0) return false;
  user.companyProfiles.splice(index, 1);
  if (user.defaultCompanyProfileId === profileId) {
    delete user.defaultCompanyProfileId;
    delete user.company;
    if (user.companyProfiles[0]) setDefaultCompanyProfile(user, user.companyProfiles[0].id);
  }
  return true;
}
