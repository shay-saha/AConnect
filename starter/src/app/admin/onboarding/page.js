"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { account, databases } from "@/lib/appwrite";
import { Query, ID } from "appwrite";
import { notify, getErrorMessage } from "@/lib/notify";

const DATABASE_ID = process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "alumniconnect_db";
const COMMUNITIES_COLLECTION_ID = process.env.NEXT_PUBLIC_COMMUNITIES_COLLECTION_ID || "communities";
const ONBOARDING_FLOWS_COLLECTION_ID = process.env.NEXT_PUBLIC_ONBOARDING_FLOWS_COLLECTION_ID || "onboarding_flows";
const ONBOARDING_MAP_COLLAPSE_BREAKPOINT = 1400;
const MEMBER_TYPE_VALUES = new Set(["student", "alumni"]);

/** Generate a time-based ID for newly created flow questions. */
const generateQuestionId = () => `q_${Date.now()}`;

/** Build the default question shape used for new and root questions. */
const createDefaultQuestion = (id, isRoot = false) => ({
  id,
  text: isRoot ? "What would you like to know?" : "New Question",
  type: "single_select",
  options: [
    { label: "Option 1", value: "option_1", next_question_id: null },
  ],
});

/** Recursively sort object keys so structure comparisons stay stable. */
const sortObjectKeysDeep = (value) => {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeysDeep);
  }
  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => {
        acc[key] = sortObjectKeysDeep(value[key]);
        return acc;
      }, {});
  }
  return value;
};

/** Create a stable signature string for the current onboarding structure. */
const getStructureSignature = (structure) => JSON.stringify(sortObjectKeysDeep(structure));

/** Normalize option values before checking reserved role tags. */
const normalizeOptionValue = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

/** Check whether a question captures student/alumni member-type values. */
const getMemberTypeCoverage = (question) => {
  const optionValues = new Set(
    Array.isArray(question?.options)
      ? question.options
          .map((option) => normalizeOptionValue(option?.value))
          .filter(Boolean)
      : []
  );

  const hasStudent = optionValues.has("student");
  const hasAlumni = optionValues.has("alumni");

  return {
    hasStudent,
    hasAlumni,
    capturesAny: hasStudent || hasAlumni,
    capturesBoth: hasStudent && hasAlumni,
  };
};

/** Analyze whether the flow captures member type in a reliable way. */
const analyzeMemberTypeSetup = (questions, rootQuestionId) => {
  const entries = Object.entries(questions || {});
  const rootQuestion = rootQuestionId ? questions?.[rootQuestionId] : null;
  const rootCoverage = getMemberTypeCoverage(rootQuestion);

  let roleQuestionId = null;
  let partialRoleQuestionId = null;

  for (const [questionId, question] of entries) {
    const coverage = getMemberTypeCoverage(question);
    if (coverage.capturesBoth && !roleQuestionId) {
      roleQuestionId = questionId;
    }
    if (coverage.capturesAny && !coverage.capturesBoth && !partialRoleQuestionId) {
      partialRoleQuestionId = questionId;
    }
  }

  const warnings = [];

  if (!roleQuestionId) {
    if (partialRoleQuestionId) {
      warnings.push(
        "A question uses only one reserved role value. The role question should offer both \"student\" and \"alumni\" so memberType can be captured reliably."
      );
    } else {
      warnings.push(
        "No question captures both \"student\" and \"alumni\". Alumni bookings and role-based UI will not work correctly until memberType is collected."
      );
    }
  } else {
    const roleQuestion = questions[roleQuestionId];
    if (roleQuestionId !== rootQuestionId) {
      warnings.push(
        "The student/alumni question is not the first question. Ask role as the root question so memberType is captured before users continue or skip the rest."
      );
    }
    if (roleQuestion?.type !== "single_select") {
      warnings.push(
        "The student/alumni question should be single choice so users can only select one member type."
      );
    }
  }

  if (rootCoverage.capturesAny && !rootCoverage.capturesBoth) {
    warnings.push(
      "The first question uses a reserved role value but does not include both \"student\" and \"alumni\" options."
    );
  }

  return {
    warnings,
    hasValidRootRoleQuestion:
      Boolean(rootQuestionId) &&
      rootCoverage.capturesBoth &&
      rootQuestion?.type === "single_select",
  };
};

/** Render the onboarding flow builder for editing branching question trees. */
export default function OnboardingFlowBuilder() {
  const [community, setCommunity] = useState(null);
  const importFileRef = useRef(null);
  const [communityLoading, setCommunityLoading] = useState(true);

  const [existingFlowId, setExistingFlowId] = useState(null);
  const [existingVersion, setExistingVersion] = useState(0);
  const [lastSavedStructureSignature, setLastSavedStructureSignature] = useState(null);
  const [questions, setQuestions] = useState({});
  const [rootQuestionId, setRootQuestionId] = useState(null);
  const [selectedQuestionId, setSelectedQuestionId] = useState(null);

  const [saving, setSaving] = useState(false);
  const [isNarrowLayout, setIsNarrowLayout] = useState(false);
  const [questionMapOpen, setQuestionMapOpen] = useState(true);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const currentStructureSignature = useMemo(() => {
    if (!rootQuestionId || !questions[rootQuestionId]) return null;
    return getStructureSignature({
      root_question_id: rootQuestionId,
      questions,
    });
  }, [rootQuestionId, questions]);
  const isFlowUnchanged =
    typeof lastSavedStructureSignature === "string" &&
    currentStructureSignature === lastSavedStructureSignature;
  const memberTypeSetup = useMemo(
    () => analyzeMemberTypeSetup(questions, rootQuestionId),
    [questions, rootQuestionId]
  );
  
  /** Normalize one imported question into the editor's expected shape. */
  const normalizeQuestion = (q, fallbackId) => {
    const safe = typeof q === "object" && q !== null ? q : {};
    const id = typeof safe.id === "string" ? safe.id : fallbackId;

    return {
      id,
      text: typeof safe.text === "string" ? safe.text : "New Question",
      type: safe.type === "multi_select" ? "multi_select" : "single_select",
      options: Array.isArray(safe.options)
        ? safe.options.map((opt) => ({
            label: typeof opt?.label === "string" ? opt.label : "Option",
            value: typeof opt?.value === "string" ? opt.value : "option",
            next_question_id:
              opt?.next_question_id === null || typeof opt?.next_question_id === "string"
                ? opt.next_question_id
                : null,
          }))
        : [],
    };
  };

  /** Validate and sanitize an imported onboarding flow structure. */
  const validateAndSanitizeStructure = (structure) => {
    const rootId = structure?.root_question_id;
    const questionsObj = structure?.questions;

    if (typeof rootId !== "string" || !rootId) {
      return { ok: false, error: "Invalid JSON: root_question_id must be a non-empty string." };
    }
    if (!questionsObj || typeof questionsObj !== "object" || Array.isArray(questionsObj)) {
      return { ok: false, error: "Invalid JSON: questions must be an object keyed by question id." };
    }

    const sanitizedQuestions = {};
    Object.entries(questionsObj).forEach(([qid, q]) => {
      if (typeof qid !== "string" || !qid) return;
      sanitizedQuestions[qid] = normalizeQuestion(q, qid);
      sanitizedQuestions[qid].id = qid;
    });

    if (!sanitizedQuestions[rootId]) {
      return { ok: false, error: "Invalid JSON: root_question_id does not exist in questions." };
    }

    Object.values(sanitizedQuestions).forEach((q) => {
      if (!Array.isArray(q.options) || q.options.length === 0) {
        q.options = [{ label: "Option 1", value: "option_1", next_question_id: null }];
      }
    });

    return { ok: true, structure: { root_question_id: rootId, questions: sanitizedQuestions } };
  };

  useEffect(() => {
    /** Load the admin's community and its latest saved onboarding flow. */
    async function init() {
      try {
        const user = await account.get();

        const response = await databases.listDocuments(
          DATABASE_ID,
          COMMUNITIES_COLLECTION_ID,
          [Query.equal("adminUserId", user.$id)]
        );

        if (response.documents.length > 0) {
          const comm = response.documents[0];
          setCommunity(comm);

          await fetchExistingFlow(comm.$id);
        } else {
          notify.warning("No community found", {
            description: "Please create a community first.",
          });
        }
      } catch (err) {
        console.error("Failed to initialize:", err);
        notify.error("Failed to load data.");
      } finally {
        setCommunityLoading(false);
      }
    }
    init();
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${ONBOARDING_MAP_COLLAPSE_BREAKPOINT}px)`);

    const syncLayoutMode = (isNarrow) => {
      setIsNarrowLayout(isNarrow);
      setQuestionMapOpen(!isNarrow);
    };

    syncLayoutMode(mediaQuery.matches);

    const handleMediaChange = (event) => {
      syncLayoutMode(event.matches);
    };

    if (mediaQuery.addEventListener) {
      mediaQuery.addEventListener("change", handleMediaChange);
    } else {
      mediaQuery.addListener(handleMediaChange);
    }

    return () => {
      if (mediaQuery.removeEventListener) {
        mediaQuery.removeEventListener("change", handleMediaChange);
      } else {
        mediaQuery.removeListener(handleMediaChange);
      }
    };
  }, []);

  /** Load the latest saved flow or initialize a default root question. */
  const fetchExistingFlow = async (communityId) => {
    try {
      const response = await databases.listDocuments(
        DATABASE_ID,
        ONBOARDING_FLOWS_COLLECTION_ID,
        [
          Query.equal("communityId", communityId),
          Query.orderDesc("version"),
          Query.limit(1),
        ]
      );

      if (response.documents.length > 0) {
        const flow = response.documents[0];
        const structure = JSON.parse(flow.structure);
        
        setExistingFlowId(flow.$id);
        setExistingVersion(flow.version);
        setQuestions(structure.questions);
        setRootQuestionId(structure.root_question_id);
        setSelectedQuestionId(structure.root_question_id);
        setLastSavedStructureSignature(
          getStructureSignature({
            root_question_id: structure.root_question_id,
            questions: structure.questions,
          })
        );
        setHasUnsavedChanges(false);
      } else {
        const rootId = "q_root";
        const defaultQuestions = {
          [rootId]: createDefaultQuestion(rootId, true),
        };
        setQuestions(defaultQuestions);
        setRootQuestionId(rootId);
        setSelectedQuestionId(rootId);
        setLastSavedStructureSignature(null);
        setHasUnsavedChanges(false);
      }
    } catch (err) {
      console.error("Failed to fetch existing flow:", err);
      const rootId = "q_root";
      const defaultQuestions = {
        [rootId]: createDefaultQuestion(rootId, true),
      };
      setQuestions(defaultQuestions);
      setRootQuestionId(rootId);
      setSelectedQuestionId(rootId);
      setLastSavedStructureSignature(null);
      setHasUnsavedChanges(false); 
    }
  };

  /** Add a new question node and select it in the editor. */
  const handleAddQuestion = () => {
    const newId = generateQuestionId();
    setQuestions((prev) => ({
      ...prev,
      [newId]: createDefaultQuestion(newId),
    }));
    setSelectedQuestionId(newId);
    setHasUnsavedChanges(true);
  };
  
  /** Open the hidden file picker for importing a flow JSON file. */
  const handleImportClick = () => {
    if (importFileRef.current) {
      importFileRef.current.value = "";
      importFileRef.current.click();
    }
  };

  /** Import a flow definition from JSON and apply it to the editor. */
  const handleImportFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (hasUnsavedChanges) {
      const ok = window.confirm(
        "Importing will replace your current unsaved changes. Continue?"
      );
      if (!ok) return;
    }

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const structureCandidate = parsed?.structure ?? parsed;

      const checked = validateAndSanitizeStructure(structureCandidate);
      if (!checked.ok) {
        notify.warning("Invalid import JSON", {
          description: checked.error,
        });
        return;
      }

      const { root_question_id, questions: sanitizedQuestions } = checked.structure;
      const ids = new Set(Object.keys(sanitizedQuestions));

      let brokenCount = 0;
      Object.values(sanitizedQuestions).forEach((q) => {
        q.options = q.options.map((opt) => {
          if (opt.next_question_id === null) return opt;
          if (!ids.has(opt.next_question_id)) {
            brokenCount++;
            return { ...opt, next_question_id: null };
          }
          return opt;
        });
      });

      setQuestions(sanitizedQuestions);
      setRootQuestionId(root_question_id);
      setSelectedQuestionId(root_question_id);

      setHasUnsavedChanges(false);

      if (brokenCount > 0) {
        notify.warning("Preset imported with fixes", {
          description: `${brokenCount} invalid link(s) were cleared. Review and save the flow.`,
        });
      } else {
        notify.info("Preset imported. Review and save the flow.");
      }
    } catch (err) {
      console.error("Import failed:", err);
      notify.error("Failed to import JSON", {
        description: "Make sure the file is valid.",
      });
    }
  };

  /** Delete a question and clear any links pointing to it. */
  const handleDeleteQuestion = (questionId) => {
    if (questionId === rootQuestionId) {
      notify.warning("Cannot delete the root question.");
      return;
    }

    const newQuestions = { ...questions };
    delete newQuestions[questionId];

    Object.keys(newQuestions).forEach((qId) => {
      newQuestions[qId] = {
        ...newQuestions[qId],
        options: newQuestions[qId].options.map((opt) => ({
          ...opt,
          next_question_id: opt.next_question_id === questionId ? null : opt.next_question_id,
        })),
      };
    });

    setQuestions(newQuestions);
    setSelectedQuestionId(rootQuestionId);
    setHasUnsavedChanges(true);
  };

  /** Update the selected question's text. */
  const handleQuestionTextChange = (text) => {
    if (!selectedQuestionId) return;
    setQuestions((prev) => ({
      ...prev,
      [selectedQuestionId]: {
        ...prev[selectedQuestionId],
        text,
      },
    }));
    setHasUnsavedChanges(true);
  };

  /** Update the selected question's answer type. */
  const handleQuestionTypeChange = (type) => {
    if (!selectedQuestionId) return;
    setQuestions((prev) => ({
      ...prev,
      [selectedQuestionId]: {
        ...prev[selectedQuestionId],
        type,
      },
    }));
    setHasUnsavedChanges(true);
  };

  /** Add an answer option to the selected question. */
  const handleAddOption = () => {
    if (!selectedQuestionId) return;
    const optionNum = questions[selectedQuestionId].options.length + 1;
    setQuestions((prev) => ({
      ...prev,
      [selectedQuestionId]: {
        ...prev[selectedQuestionId],
        options: [
          ...prev[selectedQuestionId].options,
          { label: `Option ${optionNum}`, value: `option_${optionNum}`, next_question_id: null },
        ],
      },
    }));
    setHasUnsavedChanges(true);
  };

  /** Update one option field on the selected question. */
  const handleOptionChange = (optionIndex, field, value) => {
    if (!selectedQuestionId) return;
    setQuestions((prev) => ({
      ...prev,
      [selectedQuestionId]: {
        ...prev[selectedQuestionId],
        options: prev[selectedQuestionId].options.map((opt, idx) =>
          idx === optionIndex ? { ...opt, [field]: value } : opt
        ),
      },
    }));
    setHasUnsavedChanges(true);
  };

  /** Delete an option while preserving the one-option minimum. */
  const handleDeleteOption = (optionIndex) => {
    if (!selectedQuestionId) return;
    if (questions[selectedQuestionId].options.length <= 1) {
      notify.warning("Question must have at least one option.");
      return;
    }
    setQuestions((prev) => ({
      ...prev,
      [selectedQuestionId]: {
        ...prev[selectedQuestionId],
        options: prev[selectedQuestionId].options.filter((_, idx) => idx !== optionIndex),
      },
    }));
    setHasUnsavedChanges(true);
  };

  /** Promote a question to become the root of the flow. */
  const handleSetAsRoot = (questionId) => {
    setRootQuestionId(questionId);
    setHasUnsavedChanges(true);
  };

  /** Export the current onboarding flow as a downloadable JSON file. */
  const handleExportJson = () => {
    try {
      if (!rootQuestionId || !questions[rootQuestionId]) {
        notify.warning("Root question is missing.");
        return;
      }

      const exportPayload = {
        communityId: community?.$id ?? null,
        flowId: existingFlowId ?? null,
        version: existingVersion,
        exportedAt: new Date().toISOString(),
        structure: {
          root_question_id: rootQuestionId,
          questions,
        },
      };

      const prettyJson = JSON.stringify(exportPayload, null, 2);
      const blob = new Blob([prettyJson], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);

      const fileSafeCommunity = (community?.name || community?.$id || "community")
        .toString()
        .replace(/[^a-z0-9-_]+/gi, "_")
        .toLowerCase();

      const filename = `onboarding_flow_${fileSafeCommunity}_v${existingVersion}.json`;

      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();

      setTimeout(() => URL.revokeObjectURL(url), 250);
      notify.success("Flow exported to JSON.");
    } catch (err) {
      console.error("Failed to export JSON:", err);
      notify.error("Failed to export JSON.");
    }
  };

  /** Save the current onboarding flow to Appwrite as the next version. */
  const handleSave = async () => {
    if (!community) {
      notify.error("No community found.");
      return;
    }

    if (!rootQuestionId || !questions[rootQuestionId]) {
      notify.warning("Root question is missing.");
      return;
    }

    const structure = {
      root_question_id: rootQuestionId,
      questions,
    };

    if (memberTypeSetup.warnings.length > 0) {
      const confirmed = window.confirm(
        `This flow may not capture member type correctly:\n\n- ${memberTypeSetup.warnings.join(
          "\n- "
        )}\n\nWithout a student/alumni question as the first required question, alumni bookings and role-based UI may not work correctly.\n\nSave anyway?`
      );
      if (!confirmed) {
        notify.warning("Role question review needed", {
          description:
            "Add a single-choice student/alumni root question to make memberType reliable.",
        });
        return;
      }
    }

    const currentSignature = getStructureSignature(structure);

    if (
      typeof lastSavedStructureSignature === "string" &&
      currentSignature === lastSavedStructureSignature
    ) {
      setHasUnsavedChanges(false);
      notify.info("No changes detected", {
        description: "Flow is identical to the current saved version. Save skipped.",
      });
      return;
    }

    const nextVersion = existingVersion + 1;

    setSaving(true);
    const savePromise = (async () => {
      const payload = {
        communityId: community.$id,
        version: nextVersion,
        structure: JSON.stringify(structure),
      };

      if (existingFlowId) {
        await databases.updateDocument(
          DATABASE_ID,
          ONBOARDING_FLOWS_COLLECTION_ID,
          existingFlowId,
          payload
        );
      } else {
        const newDoc = await databases.createDocument(
          DATABASE_ID,
          ONBOARDING_FLOWS_COLLECTION_ID,
          ID.unique(),
          payload
        );
        setExistingFlowId(newDoc.$id);
      }

      setExistingVersion(nextVersion);
      setLastSavedStructureSignature(currentSignature);
      setHasUnsavedChanges(false);
    })();

    notify.promise(savePromise, {
      loading: "Saving flow...",
      success: "Flow saved successfully!",
      error: (err) => `Failed to save flow: ${getErrorMessage(err)}`,
    });

    try {
      await savePromise;
    } catch (err) {
      console.error("Failed to save flow:", err);
    } finally {
      setSaving(false);
    }
  };

  /** Build the list of next-step targets for option routing. */
  const getNextStepOptions = () => {
    const options = [{ value: "", label: "— End Flow —" }];
    Object.keys(questions).forEach((qId) => {
      if (qId !== selectedQuestionId) {
        const q = questions[qId];
        const label = q.text.length > 30 ? q.text.substring(0, 30) + "..." : q.text;
        options.push({ value: qId, label: `${qId === rootQuestionId ? "🌟 " : ""}${label}` });
      }
    });
    return options;
  };

  /** Count how many option links currently point to a question. */
  const getReferencesToQuestion = (questionId) => {
    let count = 0;
    Object.values(questions).forEach((q) => {
      q.options.forEach((opt) => {
        if (opt.next_question_id === questionId) count++;
      });
    });
    return count;
  };

  if (communityLoading) {
    return (
      <main className="min-h-screen bg-[#000814] text-slate-200 flex items-center justify-center">
        <p className="text-slate-400">Loading flow builder...</p>
      </main>
    );
  }

  if (!community) {
    return (
      <main className="min-h-screen bg-[#000814] text-slate-200 flex items-center justify-center">
        <div className="text-center">
          <p className="text-red-400 mb-2">No community found.</p>
          <p className="text-slate-400 text-sm">Please create a community from the Dashboard first.</p>
        </div>
      </main>
    );
  }

  const selectedQuestion = selectedQuestionId ? questions[selectedQuestionId] : null;

  return (
    <main className="min-h-screen bg-[#000814] text-slate-200 overflow-x-hidden">
      <div className="bg-[#050C19] border-b border-white/10 px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold text-white">Onboarding Flow Builder</h1>
            <p className="text-slate-400 text-sm mt-1 truncate">
              Create question trees to tag and categorize new members
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center justify-end gap-3 sm:w-auto sm:flex-nowrap">
            {isNarrowLayout && (
              <button
                onClick={() => setQuestionMapOpen(!questionMapOpen)}
                className="h-10 shrink-0 rounded-lg border border-white/10 bg-[#0a1628] px-4 text-sm font-medium text-slate-200 transition-colors hover:bg-[#12213a]"
              >
                {questionMapOpen ? "Hide Map" : "Question Map"}
              </button>
            )}

            <input
              ref={importFileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
             onChange={handleImportFileChange}
            />
            
            <button
              onClick={handleImportClick}
              disabled={saving}
              className="bg-[#0a1628] hover:bg-[#12213a] text-slate-200 px-5 py-2 rounded-lg text-sm font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 w-40 shrink-0 whitespace-nowrap border border-white/10"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 21V9m0 0l4 4m-4-4l-4 4M4 7V4h16v3" />
              </svg>
              Import JSON
            </button>
            
            <button
              onClick={handleExportJson}
              disabled={saving || !rootQuestionId}
              className="bg-[#0a1628] hover:bg-[#12213a] text-slate-200 px-5 py-2 rounded-lg text-sm font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 w-40 shrink-0 whitespace-nowrap border border-white/10"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v12m0 0l4-4m-4 4l-4-4M4 17v3h16v-3" />
              </svg>
              Export JSON
            </button>

            <button
              onClick={handleSave}
              disabled={saving || isFlowUnchanged}
              className="bg-[#5eb3f8] hover:bg-[#4a9fe4] text-white px-5 py-2 rounded-lg text-sm font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 w-40 shrink-0 whitespace-nowrap"
            >
              {saving ? (
                <>
                  <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  Saving...
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                  Save Flow
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="relative flex h-[calc(100vh-81px)] overflow-hidden">
        {isNarrowLayout && questionMapOpen && (
          <button
            aria-label="Close question map"
            onClick={() => setQuestionMapOpen(false)}
            className="absolute inset-0 z-20 bg-black/45"
          />
        )}

        <div
          className={`${isNarrowLayout
              ? "absolute inset-y-0 left-0 z-30 w-72 max-w-[85vw] transform transition-transform duration-300"
              : "w-72"
            } ${isNarrowLayout && !questionMapOpen ? "-translate-x-full pointer-events-none" : "translate-x-0"
            } bg-[#0a1628] border-r border-white/5 flex flex-col`}
        >
          <div className="p-4 border-b border-white/5">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-white font-semibold">Question Map</h2>
              <span className="text-xs text-slate-500">{Object.keys(questions).length} questions</span>
            </div>
            <button
              onClick={handleAddQuestion}
              className="w-full bg-[#01294D] hover:bg-[#023e73] text-white py-2 px-3 rounded-lg text-sm font-medium transition-colors flex items-center justify-center gap-2"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add Question
            </button>
          </div>

          <div className="flex-1 overflow-y-auto panel-scrollbar p-2 space-y-1">
            {Object.keys(questions).map((qId) => {
              const q = questions[qId];
              const isRoot = qId === rootQuestionId;
              const isSelected = qId === selectedQuestionId;
              const refs = getReferencesToQuestion(qId);

              return (
                <button
                  key={qId}
                  onClick={() => {
                    setSelectedQuestionId(qId);
                    if (isNarrowLayout) setQuestionMapOpen(false);
                  }}
                  className={`w-full text-left p-3 rounded-lg transition-colors ${
                    isSelected
                      ? "bg-[#01294D] border border-[#5eb3f8]/50"
                      : "bg-[#050C19] hover:bg-[#0a1628] border border-transparent"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {isRoot && (
                      <span className="text-yellow-400 text-sm" title="Root Question">🌟</span>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-medium truncate ${isSelected ? "text-white" : "text-slate-300"}`}>
                        {q.text.length > 25 ? q.text.substring(0, 25) + "..." : q.text}
                      </p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className={`text-xs ${isSelected ? "text-slate-300" : "text-slate-500"}`}>
                          {q.type === "single_select" ? "Single" : "Multi"} • {q.options.length} opts
                        </span>
                        {refs > 0 && (
                          <span className="text-xs text-[#5eb3f8]">← {refs}</span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="p-3 border-t border-white/5 text-xs text-slate-500">
            <div className="flex items-center gap-2 mb-1">
              <span>🌟</span>
              <span>Root (starting) question</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[#5eb3f8]">← N</span>
              <span>Incoming references</span>
            </div>
          </div>
        </div>

        <div className="min-w-0 flex-1 overflow-y-auto panel-scrollbar p-4 sm:p-6">
          {selectedQuestion ? (
            <div className="max-w-2xl mx-auto space-y-6">
              <div className="bg-[#050C19] border border-white/10 rounded-xl p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-white font-semibold">Edit Question</h3>
                  <div className="flex items-center gap-2">
                    {selectedQuestionId !== rootQuestionId && (
                      <button
                        onClick={() => handleSetAsRoot(selectedQuestionId)}
                        className="text-xs text-yellow-400 hover:text-yellow-300 px-3 py-1 rounded border border-yellow-400/30 hover:border-yellow-400/50 transition-colors"
                      >
                        🌟 Set as Root
                      </button>
                    )}
                    {selectedQuestionId !== rootQuestionId && (
                      <button
                        onClick={() => handleDeleteQuestion(selectedQuestionId)}
                        className="text-xs text-red-400 hover:text-red-300 px-3 py-1 rounded border border-red-400/30 hover:border-red-400/50 transition-colors"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                <div className="mb-4">
                  <span className="text-xs font-mono text-slate-500 bg-slate-800 px-2 py-1 rounded">
                    ID: {selectedQuestionId}
                    {selectedQuestionId === rootQuestionId && " (Root)"}
                  </span>
                </div>

                <div className="mb-4">
                  <label className="block text-sm font-medium text-slate-300 mb-2">
                    Question Text
                  </label>
                  <input
                    type="text"
                    value={selectedQuestion.text}
                    onChange={(e) => handleQuestionTextChange(e.target.value)}
                    placeholder="Enter your question..."
                    className="w-full px-4 py-3 bg-[#0a1628] border border-white/10 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8] transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-2">
                    Question Type
                  </label>
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <button
                      onClick={() => handleQuestionTypeChange("single_select")}
                      className={`flex-1 py-3 px-4 rounded-lg border text-sm font-medium transition-all ${
                        selectedQuestion.type === "single_select"
                          ? "bg-[#01294D] border-[#5eb3f8] text-white ring-2 ring-[#5eb3f8]/20"
                          : "bg-[#0a1628] border-white/10 text-slate-400 hover:border-white/20 hover:text-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-center gap-2 mb-1">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        Single Choice
                      </div>
                      <p className="text-xs mt-1 opacity-70">User picks one option</p>
                    </button>
                    <button
                      onClick={() => handleQuestionTypeChange("multi_select")}
                      className={`flex-1 py-3 px-4 rounded-lg border text-sm font-medium transition-all ${
                        selectedQuestion.type === "multi_select"
                          ? "bg-[#01294D] border-[#5eb3f8] text-white ring-2 ring-[#5eb3f8]/20"
                          : "bg-[#0a1628] border-white/10 text-slate-400 hover:border-white/20 hover:text-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-center gap-2 mb-1">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                        </svg>
                        Multi Choice
                      </div>
                      <p className="text-xs mt-1 opacity-70">User picks multiple options</p>
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-[#050C19] border border-white/10 rounded-xl p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-white font-semibold">Answer Options</h3>
                  <button
                    onClick={handleAddOption}
                    className="text-[#5eb3f8] hover:text-[#7ec4fa] text-sm font-medium flex items-center gap-1"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Add Option
                  </button>
                </div>

                <div className="space-y-3">
                  {selectedQuestion.options.map((option, idx) => (
                    <div
                      key={idx}
                      className="bg-[#0a1628] border border-white/5 rounded-lg p-4"
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-8 h-8 rounded-full bg-[#01294D] flex items-center justify-center text-[#5eb3f8] text-sm font-bold shrink-0">
                          {idx + 1}
                        </div>

                        <div className="flex-1 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs text-slate-400 mb-1">Display Label</label>
                              <input
                                type="text"
                                value={option.label}
                                onChange={(e) => handleOptionChange(idx, "label", e.target.value)}
                                placeholder="Label shown to user"
                                className="w-full px-3 py-2 bg-[#050C19] border border-white/10 rounded-lg text-white text-sm placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8]"
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-slate-400 mb-1">Tag Value</label>
                              <input
                                type="text"
                                value={option.value}
                                onChange={(e) => handleOptionChange(idx, "value", e.target.value)}
                                placeholder="Value stored as tag"
                                className="w-full px-3 py-2 bg-[#050C19] border border-white/10 rounded-lg text-white text-sm placeholder-slate-500 focus:outline-none focus:border-[#5eb3f8]"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs text-slate-400 mb-1">Next Step</label>
                            <div className="relative group">
                              <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-[#5eb3f8]">
                                {option.next_question_id ? (
                                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 9l3 3m0 0l-3 3m3-3H8m13 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                                  </svg>
                                ) : (
                                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                  </svg>
                                )}
                              </div>
                              <select
                                value={option.next_question_id || ""}
                                onChange={(e) => handleOptionChange(idx, "next_question_id", e.target.value || null)}
                                className="w-full pl-10 pr-8 py-2 bg-[#050C19] border border-white/10 rounded-lg text-white text-sm focus:outline-none focus:border-[#5eb3f8] focus:ring-2 focus:ring-[#5eb3f8]/20 cursor-pointer appearance-none hover:border-white/20 transition-all"
                              >
                                {getNextStepOptions().map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-slate-400 group-hover:text-slate-300 transition-colors">
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                </svg>
                              </div>
                            </div>
                          </div>
                        </div>

                        <button
                          onClick={() => handleDeleteOption(idx)}
                          className="text-slate-500 hover:text-red-400 transition-colors p-1"
                          title="Delete option"
                        >
                          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {selectedQuestion.options.length === 0 && (
                  <p className="text-slate-500 text-sm text-center py-4">
                    No options yet. Click &quot;Add Option&quot; to create one.
                  </p>
                )}
              </div>

              <div className="bg-[#0a1628]/50 border border-dashed border-white/10 rounded-xl p-4">
                <p className="text-slate-400 text-sm text-center">
                  💡 <strong>Tip:</strong> Use &quot;End Flow&quot; as the next step for final
                  questions. Selected option values are saved on the user&apos;s profile. Role
                  values like &quot;student&quot; or &quot;alumni&quot; are stored as
                  memberType; other values are stored as tags.
                </p>
              </div>

              {memberTypeSetup.warnings.length > 0 ? (
                <div className="bg-amber-500/10 border border-amber-400/30 rounded-xl p-4">
                  <p className="text-amber-200 text-sm font-semibold mb-2">
                    Role capture warning
                  </p>
                  <ul className="list-disc pl-5 space-y-1 text-sm text-amber-100/90">
                    {memberTypeSetup.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                  <p className="text-xs text-amber-100/70 mt-3">
                    Recommended setup: make the first question a required single-choice
                    student/alumni question.
                  </p>
                </div>
              ) : (
                <div className="bg-emerald-500/10 border border-emerald-400/20 rounded-xl p-4">
                  <p className="text-emerald-200 text-sm">
                    Role capture looks good. This flow starts with a single-choice
                    student/alumni question, so memberType can be set before other tags.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <svg className="w-16 h-16 text-slate-600 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
              <p className="text-slate-400 text-lg mb-2">Select a Question</p>
              <p className="text-slate-500 text-sm">
                Choose a question from the sidebar to edit, or create a new one.
              </p>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
