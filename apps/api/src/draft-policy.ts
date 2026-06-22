import type { Material } from "./types.js";

function normalizedHeading(value: string) {
  return value.replace(/^附件[\d-]+/u, "").replace(/[\s：:（）()《》【】\[\]]/g, "").toLowerCase();
}

function matchesRequirement(heading: string, requirement: string) {
  const normalized = normalizedHeading(heading);
  const target = normalizedHeading(requirement);
  return normalized === target || normalized.endsWith(target) || (normalized.length >= 4 && target.startsWith(normalized));
}

export function blankMissingRequirementSections(markdown: string, requirementNames: string[]) {
  if (!requirementNames.length) return markdown;
  const output: string[] = [];
  const found = new Set<string>();
  let skipBody = false;

  for (const line of markdown.replace(/\r/g, "").split("\n")) {
    const heading = line.match(/^#{1,6}\s+(.+?)\s*$/);
    if (heading) {
      const requirement = requirementNames.find((name) => matchesRequirement(heading[1], name));
      if (requirement) {
        if (!found.has(requirement)) output.push(`## ${requirement}`);
        found.add(requirement);
        skipBody = true;
        continue;
      }
      skipBody = false;
    }
    if (!skipBody) output.push(line);
  }

  requirementNames.filter((name) => !found.has(name)).forEach((name) => output.push("", `## ${name}`));
  return output.join("\n").trim();
}

export function ensureRequirementHeadings(markdown: string, requirementNames: string[]) {
  const headings = markdown.match(/^#{1,6}\s+.+$/gm)?.map((line) => line.replace(/^#{1,6}\s+/, "")) ?? [];
  const missing = requirementNames.filter((name) => !headings.some((heading) => matchesRequirement(heading, name)));
  return missing.length ? `${markdown.trim()}\n\n${missing.map((name) => `## ${name}`).join("\n\n")}` : markdown;
}

export function sanitizeConflictingIdentityFacts(markdown: string, materials: Material[]) {
  const fields = materials.flatMap((material) => material.extraction ? [material.extraction.fields] : []);
  const groups: Array<{ keys: string[]; placeholder: string }> = [
    { keys: ["businessName", "companyName"], placeholder: "[[待补充:投标人名称]]" },
    { keys: ["unifiedSocialCreditCode", "creditCode"], placeholder: "[[待补充:统一社会信用代码]]" }
  ];
  let output = markdown;
  groups.forEach(({ keys, placeholder }) => {
    const values = [...new Set(fields.flatMap((field) => keys.map((key) => field[key]?.trim()).filter((value): value is string => Boolean(value))))];
    if (values.length > 1) values.forEach((value) => { output = output.split(value).join(placeholder); });
  });
  return output;
}
