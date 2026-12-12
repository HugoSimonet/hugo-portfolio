import { site } from "@/lib/content";

export const dynamic = "force-static";

export function GET() {
  return Response.json(
    {
      name: site.name,
      role: site.role,
      email: site.email,
      linkedin: site.linkedin,
      github: site.github,
      resume: site.resume,
      location: site.location,
      now: {
        title: "Senior Analyst, Strategy & Analytics",
        company: "E15 Group, Compass Group USA",
        since: "2026-12",
      },
    },
    { headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
