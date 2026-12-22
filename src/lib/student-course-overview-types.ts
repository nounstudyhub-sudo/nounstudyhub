import type { CourseStudyMaterials } from "@/app/study-material-actions";

export type StudentCourseOverview = {
  course: CourseStudyMaterials & {
    id: string;
    code: string;
    title: string;
    description: string;
    questionCount: number;
    favorite: boolean;
    isAuthenticated: boolean;
  };
  banks: {
    id: string;
    year: number | null;
    name?: string | null;
    source?: string | null;
    questionCount: number;
  }[];
  modules: {
    id: string;
    title: string;
    units: { id: string; title: string; content: string }[];
  }[];
  progress: {
    activeModuleId: string | null;
    activeUnitId: string | null;
    viewedModuleIds: string[];
    viewedUnitIds: string[];
  } | null;
};
