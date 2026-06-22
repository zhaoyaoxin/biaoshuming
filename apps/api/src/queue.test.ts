import { describe, expect, it } from "vitest";
import { requiredMaterialGaps } from "./queue.js";
import type { Material, Project } from "./types.js";

describe("pipeline preconditions", () => {
  it("reports only missing user facts and insufficient evidence counts", () => {
    const project = {
      analysis: {
        requiredMaterials: [
          { name: "投标报价表", category: "报价", source: "analysis", required: true, fulfillment: "user_input", targetSection: "business", allowMultiple: false, minimumCount: 1 },
          { name: "业绩合同", category: "业绩", source: "analysis", required: true, fulfillment: "upload", targetSection: "evidence", allowMultiple: true, minimumCount: 2 },
          { name: "响应函", category: "商务", source: "analysis", required: true, fulfillment: "generate", targetSection: "business", allowMultiple: false, minimumCount: 1 }
        ]
      }
    } as Project;
    const materials = [
      { name: "业绩合同", status: "approved" },
      { name: "投标报价表", status: "processing" }
    ] as Material[];

    expect(requiredMaterialGaps(project, materials)).toEqual([
      "投标报价表（还需 1 份）",
      "业绩合同（还需 1 份）"
    ]);
  });
});
