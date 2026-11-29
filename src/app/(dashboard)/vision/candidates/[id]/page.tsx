// Candidate Detail: the full audit of one camera finding. Brief §7.1 screen 7.
import { VisionHeader } from "@/components/vision/vision-header";
import { CandidateDetailScreen } from "@/components/vision/candidate-detail";

export const dynamic = "force-dynamic";

export default async function VisionCandidatePage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  return (
    <div>
      <VisionHeader
        active="register"
        title="Camera finding"
        crumbs={[{ label: "Review Queue", href: "/vision?tab=register" }, { label: "Finding" }]}
      />
      <CandidateDetailScreen candidateId={id} />
    </div>
  );
}
