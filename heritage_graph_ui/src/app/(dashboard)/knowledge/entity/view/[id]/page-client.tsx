"use client";

import { getPublicApiUrl } from '@/lib/api-base';
import { useParams, useRouter } from "next/navigation";
import { useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import { ArrowLeft, Calendar, User, Tag, Edit, ExternalLink, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OntologyUnavailablePanel } from "@/components/ontology/OntologyUnavailablePanel";
import { useOntology } from "@/lib/ontology/OntologyProvider";
import type { OntologyClass, OntologyField } from "@/lib/ontology";
import { motion } from "framer-motion";
import { nepaliNameFromRecord } from "@/lib/knowledge/entity-view-utils";
import { IconSparkles } from "@tabler/icons-react";
import { ReactionButtons } from "@/components/reaction-buttons";
import { ShareButton } from "@/components/share-button";
import { ForkButton, ForkList } from "@/components/fork-button";
import { ForkTreeView } from "@/components/fork-tree-view";
import { EntityComments } from "@/components/entity-comments";
import { Separator } from "@/components/ui/separator";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";

const API_BASE_URL = getPublicApiUrl();
const fadeInUp = { initial: { opacity: 1, y: 10 }, animate: { opacity: 1, y: 0, transition: { duration: 0.3 } } };
const staggerContainer = { initial: { opacity: 1 }, animate: { opacity: 1, transition: { staggerChildren: 0.05 } } };

function formatDate(dateString: string) {
  try { return new Date(dateString).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }); } catch { return dateString; }
}
function formatFieldValue(value: unknown, field?: OntologyField): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value);
}

export default function EntityViewPage() {
  const params = useParams();
  const router = useRouter();
  const { data: session } = useSession();
  const { getOntologyClass } = useOntology();
  const domain = "entity"; // Fixed domain for this route
  const id = params.id as string;
  const ontologyClass = getOntologyClass(domain);
  const [record, setRecord] = useState<Record<string, unknown> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("details");

  const fetchRecord = useCallback(async () => {
    if (!ontologyClass) return;
    setIsLoading(true); setError(null);
    try {
      const token = (session as any)?.accessToken;
      const url = `${API_BASE_URL}${ontologyClass.apiEndpoint}${id}/`;
      const data = await apiFetchJson<Record<string, unknown>>(url, {
        headers: token
          ? { Authorization: `Bearer ${token}`, Accept: "application/json" }
          : { Accept: "application/json" },
      });
      setRecord(data);
    } catch (err: unknown) {
      const msg = getApiErrorMessage(
        err,
        `Could not load this ${ontologyClass.label.toLowerCase()}.`
      );
      setError(msg);
      toast.error(msg);
    }
    finally { setIsLoading(false); }
  }, [ontologyClass, id, session]);

  useEffect(() => { fetchRecord(); }, [fetchRecord]);

  if (!ontologyClass) {
    return <OntologyUnavailablePanel variant="knowledge" missingKey={domain} />;
  }

  if (isLoading) {
    return (
      <div className="py-12 text-center">
        <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-primary border-r-transparent" />
        <p className="text-muted-foreground mt-4">Loading {ontologyClass.label.toLowerCase()}…</p>
      </div>
    );
  }

  if (error || !record) {
    return (
      <div className="py-12 text-center space-y-4">
        <h2 className="text-2xl font-bold">Error</h2>
        <p className="text-muted-foreground">{error || "Record not found."}</p>
        <Button variant="outline" onClick={() => router.push(`/knowledge/${ontologyClass.key}`)}><ArrowLeft className="h-4 w-4 mr-2" /> Back to {ontologyClass.labelPlural}</Button>
      </div>
    );
  }

  const sections = ontologyClass.sections || [{ key: "basic", label: "Details" }];
  const fieldsBySection: Record<string, OntologyField[]> = {};
  for (const section of sections) {
    fieldsBySection[section.key] = ontologyClass.fields.filter((f) => (f.section || "basic") === section.key).sort((a, b) => (a.order || 99) - (b.order || 99));
  }

  const displayName = (record.name as string) || (record.title as string) || `${ontologyClass.label} #${id}`;
  const status = record.status as string | undefined;
  const entityId = (record.entity_id as string) || id;

  return (
    <motion.div initial="initial" animate="animate" variants={staggerContainer} className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <motion.div variants={fadeInUp} className="border border-border bg-card p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2">
            <Button variant="ghost" size="sm" onClick={() => router.push(`/knowledge/${ontologyClass.key}`)}>
              <ArrowLeft className="h-4 w-4 mr-2" /> Back to {ontologyClass.labelPlural}
            </Button>
            <h1 className="font-serif text-2xl md:text-3xl font-semibold text-foreground">{displayName}</h1>
            {nepaliNameFromRecord(record) ? (
              <p lang="ne" className="text-xl text-foreground">{nepaliNameFromRecord(record)}</p>
            ) : null}
            <div className="flex items-center gap-2 flex-wrap">
              {status && <Badge variant="secondary" className="capitalize">{status.replace(/_/g, " ")}</Badge>}
              <Badge variant="outline" className="gap-1"><Tag className="h-3 w-3" /> {ontologyClass.label}</Badge>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ReactionButtons entityId={entityId} />
            <ShareButton entityId={entityId} entityName={displayName} />
            <ForkButton entityId={entityId} entityName={displayName} />
          </div>
        </div>
      </motion.div>

      {/* Content Tabs */}
      <motion.div variants={fadeInUp}>
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="mb-4">
            <TabsTrigger value="details">Details</TabsTrigger>
            <TabsTrigger value="comments">Comments</TabsTrigger>
            <TabsTrigger value="forks">Forks</TabsTrigger>
          </TabsList>

          <TabsContent value="details" className="space-y-4">
            {sections.map((section) => (
              <div key={section.key} className="border border-border bg-card p-4">
                <h3 className="label-caps mb-3 border-b border-border pb-2 text-muted-foreground">{section.label}</h3>
                <Table>
                  <TableBody>
                    {(fieldsBySection[section.key] || []).map((field) => (
                      <TableRow key={field.key}>
                        <TableCell className="label-caps w-1/3 text-muted-foreground">{field.label}</TableCell>
                        <TableCell>{formatFieldValue(record[field.key], field)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ))}
          </TabsContent>

          <TabsContent value="comments">
            <EntityComments entityId={entityId} />
          </TabsContent>

          <TabsContent value="forks">
            <ForkTreeView entityId={entityId} />
          </TabsContent>
        </Tabs>
      </motion.div>
    </motion.div>
  );
}
