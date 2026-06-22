import type { CompanyProfile, EngineStatus, Material, Project, ProjectDetail, SavedCompanyProfile, Task, TaskType, User } from "./types";

const API_URL = import.meta.env.VITE_API_URL ?? "";

export class ApiError extends Error {}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("biaoshu_token");
  const response = await fetch(`${API_URL}/api${path}`, {
    ...init,
    headers: {
      ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error ?? "请求失败");
  return data as T;
}

export const api = {
  health: () => request<EngineStatus>("/health"),
  login: (email: string, password: string) => request<{ token: string; user: User }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  register: (name: string, email: string, password: string) => request<{ token: string; user: User }>("/auth/register", { method: "POST", body: JSON.stringify({ name, email, password }) }),
  me: () => request<{ user: User }>("/me"),
  projects: () => request<{ projects: Project[] }>("/projects"),
  project: (id: string) => request<ProjectDetail>(`/projects/${id}`),
  createProject: (name: string, purpose: string, companyProfileId?: string) => request<{ project: Project }>("/projects", { method: "POST", body: JSON.stringify({ name, purpose, companyProfileId: companyProfileId || undefined }) }),
  uploadTender: (id: string, data: FormData) => request<{ project: Project; task: Task }>(`/projects/${id}/tender`, { method: "POST", body: data }),
  confirmTender: (id: string, text?: string) => request<{ project: Project; task: Task }>(`/projects/${id}/tender/confirm`, { method: "POST", body: JSON.stringify({ text }) }),
  createTask: (id: string, type: Exclude<TaskType, "material_extraction">) => request<{ task: Task }>(`/projects/${id}/tasks`, { method: "POST", body: JSON.stringify({ type }) }),
  uploadMaterial: (id: string, data: FormData) => request<{ material: Material; task: Task }>(`/projects/${id}/materials`, { method: "POST", body: data }),
  confirmMaterial: (id: string, materialId: string, text?: string) => request<{ material: Material }>(`/projects/${id}/materials/${materialId}/confirm`, { method: "POST", body: JSON.stringify({ text }) }),
  retryMaterial: (id: string, materialId: string) => request<{ material: Material; task: Task }>(`/projects/${id}/materials/${materialId}/retry`, { method: "POST", body: JSON.stringify({}) }),
  startPipeline: (id: string) => request<{ tasks: Task[] }>(`/projects/${id}/pipeline`, { method: "POST", body: JSON.stringify({}) }),
  downloadDocument: async (id: string, fileName: string) => {
    const token = localStorage.getItem("biaoshu_token");
    const response = await fetch(`${API_URL}/api/projects/${id}/document`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) throw new ApiError((await response.json().catch(() => ({}))).error ?? "下载失败");
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a"); link.href = url; link.download = fileName; link.click(); URL.revokeObjectURL(url);
  },
  purchase: (packageId: "starter" | "team" | "pro") => request<{ credits: number }>("/credits/purchase", { method: "POST", body: JSON.stringify({ packageId }) }),
  updateCompany: (company: CompanyProfile) => request<{ user: User }>("/me/company", { method: "PUT", body: JSON.stringify(company) }),
  addCompanyProfile: (profile: Omit<SavedCompanyProfile, "id" | "createdAt" | "updatedAt">) => request<{ profile: SavedCompanyProfile; user: User }>("/me/company-profiles", { method: "POST", body: JSON.stringify(profile) }),
  updateCompanyProfile: (id: string, profile: Omit<SavedCompanyProfile, "id" | "createdAt" | "updatedAt">) => request<{ profile: SavedCompanyProfile; user: User }>(`/me/company-profiles/${id}`, { method: "PUT", body: JSON.stringify(profile) }),
  useCompanyProfile: (id: string) => request<{ profile: SavedCompanyProfile; user: User }>(`/me/company-profiles/${id}/use`, { method: "POST", body: JSON.stringify({}) }),
  deleteCompanyProfile: (id: string) => request<{ user: User }>(`/me/company-profiles/${id}`, { method: "DELETE" })
};
