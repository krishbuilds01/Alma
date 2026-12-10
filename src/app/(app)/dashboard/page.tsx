import { redirect } from "next/navigation";
import { verifySessionUser } from "@/lib/dal";
import {
  getRoleDashboard,
  isAdminRole,
  isMentorRole,
  isOfficerRole,
  isStudentRole,
} from "@/lib/token-verify";

export default async function DashboardPage() {
  const session = await verifySessionUser();
  if (
    session &&
    (isStudentRole(session.role) ||
      isMentorRole(session.role) ||
      isOfficerRole(session.role) ||
      isAdminRole(session.role))
  ) {
    redirect(getRoleDashboard(session.role));
  }

  redirect("/api/v1/auth/clear-session");
}
