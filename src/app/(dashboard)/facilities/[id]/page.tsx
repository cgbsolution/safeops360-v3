import Link from "next/link";
import { notFound } from "next/navigation";
import { Settings2 } from "lucide-react";
import { backendFetch } from "@/lib/backend/fetch";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/server";
import { ProfileDetail } from "./profile-detail";
import type { FactoryProfileDetail } from "../lib";

export const dynamic = "force-dynamic";

export default async function FactoryProfilePage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requirePermission("FACILITY.READ");
  const { id } = await props.params;
  const sp = await props.searchParams;

  let profile: FactoryProfileDetail;
  try {
    profile = await backendFetch<FactoryProfileDetail>(`/api/factory/profiles/${id}`);
  } catch {
    notFound();
  }

  return (
    <div>
      <PageHeader
        title={`${profile.factoryCode} — ${profile.factoryName}`}
        breadcrumbs={[{ label: "Facilities", href: "/facilities" }, { label: profile.factoryName }]}
        action={
          // The factory profile is the detail on a plant (same site): the plant's
          // own name, areas, departments, access and archive live one click away.
          <Button asChild variant="outline">
            <Link href={`/facilities/plants/${profile.siteId}`}>
              <Settings2 size={16} className="mr-1" /> Plant settings
            </Link>
          </Button>
        }
      />
      <ProfileDetail profile={profile} initialTab={sp.tab} />
    </div>
  );
}
