import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { ProgramForm } from "../../program-form";
import { requirePermission } from "@/lib/auth/server";
import { ACTIVE_PLANT } from "@/lib/plants/plant-admin";

export const dynamic = "force-dynamic";

export default async function EditTrainingProgramPage(props: {
  params: Promise<{ id: string }>;
}) {
  await requirePermission("TRAINING.UPDATE");
  const params = await props.params;

  const program = await prisma.trainingProgram.findUnique({ where: { id: params.id } });
  if (!program) return notFound();
  // Active plants, plus the program's own plant if that has since been archived.
  const plants = await prisma.plant.findMany({
    where: program.plantId ? { OR: [ACTIVE_PLANT, { id: program.plantId }] } : ACTIVE_PLANT,
    select: { id: true, name: true },
    orderBy: { name: "asc" }
  });

  return (
    <div className="max-w-5xl">
      <PageHeader
        title={`Edit ${program.programName ?? program.name}`}
        description="Safety-sensitive changes (passing score, validity, mandatory mappings, SafeOps gates) flip an APPROVED program back to UNDER_REVIEW."
        breadcrumbs={[
          { label: "Training", href: "/training" },
          { label: "Programs", href: "/training/programs" },
          { label: program.programCode ?? program.code, href: `/training/programs/${program.id}` },
          { label: "Edit" }
        ]}
      />
      <ProgramForm
        plants={plants}
        initial={{
          id: program.id,
          programCode: program.programCode ?? program.code,
          programName: program.programName ?? program.name,
          description: program.description ?? "",
          category: program.category ?? "TECHNICAL",
          type: program.type ?? "CLASSROOM",
          ownerId: program.ownerId,
          plantId: program.plantId,
          isStatutory: program.isStatutory,
          statutoryReference: program.statutoryReference ?? "",
          isMandatoryForRoles: program.isMandatoryForRoles ?? [],
          isMandatoryForActivities: program.isMandatoryForActivities ?? [],
          isMandatoryForPermitTypes: program.isMandatoryForPermitTypes ?? [],
          durationHours: program.durationHours,
          durationSessions: program.durationSessions,
          maxParticipantsPerBatch: program.maxParticipantsPerBatch,
          language: program.language ?? [],
          prerequisitePrograms: program.prerequisitePrograms ?? [],
          prerequisiteRoles: program.prerequisiteRoles ?? [],
          minimumExperienceMonths: program.minimumExperienceMonths,
          medicalFitnessRequired: program.medicalFitnessRequired,
          hasAssessment: program.hasAssessment,
          assessmentType: program.assessmentType,
          passingScorePercent: program.passingScorePercent,
          practicalAssessmentRubric: program.practicalAssessmentRubric ?? "",
          attemptsAllowed: program.attemptsAllowed,
          issuesCertificate: program.issuesCertificate,
          certificateTemplateUrl: program.certificateTemplateUrl ?? "",
          certificateValidityMonths: program.certificateValidityMonths,
          certificateExpiryGracePeriodDays: program.certificateExpiryGracePeriodDays,
          refresherProgramCode: program.refresherProgramCode ?? "",
          learningObjectives: program.learningObjectives ?? [],
          approvedTrainerIds: program.approvedTrainerIds ?? [],
          externalTrainerAllowed: program.externalTrainerAllowed,
          trainerQualifications: program.trainerQualifications ?? "",
          evaluatesEffectiveness: program.evaluatesEffectiveness,
          effectivenessReviewMonths: program.effectivenessReviewMonths,
          blocksPtwIfMissing: program.blocksPtwIfMissing,
          blocksRoleAssignmentIfMissing: program.blocksRoleAssignmentIfMissing,
          blocksContractorOnboardingIfMissing: program.blocksContractorOnboardingIfMissing
        }}
      />
    </div>
  );
}
