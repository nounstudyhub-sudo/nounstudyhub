import AdminDashboardPage from "../../dashboard/page";

export default async function CourseStudyMaterialsAdminPage({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  return <AdminDashboardPage initialSection="study-material-detail" studyMaterialCourseId={courseId} />;
}
