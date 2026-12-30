// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTranslator } from "../../moderation/__tests__/testkit";

vi.mock("next-intl", () => ({ useTranslations: (ns: string) => makeTranslator(ns) }));
// Render motion wrappers as plain elements so questions swap synchronously.
vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: ReactNode }) => children,
  motion: {
    div: ({ children, className }: { children: ReactNode; className?: string }) => (
      <div className={className}>{children}</div>
    ),
  },
  useReducedMotion: () => true,
}));

import { ChoiceCards } from "../choice-cards";
import { QuestionFlow, type FlowQuestion } from "../question-flow";

afterEach(cleanup);

interface HarnessProps {
  questions: FlowQuestion[];
  canAdvance?: (key: string) => boolean;
  onSubmit?: () => void;
}

function Harness({ questions, canAdvance = () => true, onSubmit = () => {} }: HarnessProps) {
  const [index, setIndex] = useState(0);
  return (
    <QuestionFlow
      questions={questions}
      index={index}
      onIndexChange={setIndex}
      canAdvance={canAdvance}
      onSubmit={onSubmit}
      submitLabel="Submit contribution"
    />
  );
}

const textQuestion = (key: string, over: Partial<FlowQuestion> = {}): FlowQuestion => ({
  key,
  sectionLabel: "Basics",
  content: <input aria-label={key} />,
  ...over,
});

describe("QuestionFlow", () => {
  it("shows one question at a time with its section and progress", () => {
    render(<Harness questions={[textQuestion("name"), textQuestion("place")]} />);
    expect(screen.getByLabelText("name")).toBeTruthy();
    expect(screen.queryByLabelText("place")).toBeNull();
    expect(screen.getByText("Basics")).toBeTruthy();
    expect(screen.getByText("0% done · question 1 of 2")).toBeTruthy();
  });

  it("moves on when Enter is pressed in an answer", () => {
    render(<Harness questions={[textQuestion("name"), textQuestion("place")]} />);
    fireEvent.keyDown(screen.getByLabelText("name"), { key: "Enter" });
    expect(screen.getByLabelText("place")).toBeTruthy();
    expect(screen.getByText("50% done · question 2 of 2")).toBeTruthy();
  });

  it("stays on a question the form says is not answered yet", () => {
    const canAdvance = vi.fn(() => false);
    render(
      <Harness
        questions={[textQuestion("name", { required: true }), textQuestion("place")]}
        canAdvance={canAdvance}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /OK/ }));
    expect(canAdvance).toHaveBeenCalledWith("name");
    expect(screen.getByLabelText("name")).toBeTruthy();
  });

  it("offers Skip on an empty optional question and OK once answered", () => {
    const { rerender } = render(
      <Harness questions={[textQuestion("name"), textQuestion("place")]} />,
    );
    expect(screen.getByRole("button", { name: /Skip/ })).toBeTruthy();
    rerender(
      <Harness questions={[textQuestion("name", { answered: true }), textQuestion("place")]} />,
    );
    expect(screen.getByRole("button", { name: /OK/ })).toBeTruthy();
  });

  it("goes back with the previous-question arrow", () => {
    render(<Harness questions={[textQuestion("name"), textQuestion("place")]} />);
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    expect(screen.getByLabelText("place")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Previous question" }));
    expect(screen.getByLabelText("name")).toBeTruthy();
  });

  it("submits from the last question", () => {
    const onSubmit = vi.fn();
    render(<Harness questions={[textQuestion("name")]} onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: "Submit contribution" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("keeps Enter for new lines in a long answer and moves on with Ctrl + Enter", () => {
    render(
      <Harness
        questions={[
          { key: "note", sectionLabel: "Basics", multiline: true, content: <textarea aria-label="note" /> },
          textQuestion("place"),
        ]}
      />,
    );
    expect(screen.getByText("Ctrl + Enter ↵")).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText("note"), { key: "Enter" });
    expect(screen.getByLabelText("note")).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText("note"), { key: "Enter", ctrlKey: true });
    expect(screen.getByLabelText("place")).toBeTruthy();
  });

  it("chooses an answer card with its letter key", () => {
    const onToggle = vi.fn();
    render(
      <Harness
        questions={[
          {
            key: "kind",
            sectionLabel: "Basics",
            content: (
              <ChoiceCards
                labelledBy="kind-label"
                options={[
                  { value: "temple", label: "Temple" },
                  { value: "stupa", label: "Stupa" },
                ]}
                selected={[]}
                onToggle={onToggle}
              />
            ),
          },
        ]}
      />,
    );
    fireEvent.keyDown(screen.getByRole("radio", { name: /Temple/ }), { key: "b" });
    expect(onToggle).toHaveBeenCalledWith("stupa");
  });

  it("does not treat typing in a text answer as a letter shortcut", () => {
    const onToggle = vi.fn();
    render(
      <Harness
        questions={[
          {
            key: "mixed",
            sectionLabel: "Basics",
            content: (
              <>
                <input aria-label="other" />
                <ChoiceCards
                  labelledBy="mixed-label"
                  options={[{ value: "a", label: "Alpha" }]}
                  selected={[]}
                  onToggle={onToggle}
                />
              </>
            ),
          },
        ]}
      />,
    );
    fireEvent.keyDown(screen.getByLabelText("other"), { key: "a" });
    expect(onToggle).not.toHaveBeenCalled();
  });
});

describe("ChoiceCards", () => {
  it("marks the selected answer and letters each card", () => {
    render(
      <ChoiceCards
        labelledBy="x"
        options={[
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ]}
        selected={["no"]}
        onToggle={() => {}}
      />,
    );
    const no = screen.getByRole("radio", { name: /No/ });
    expect(no.getAttribute("aria-checked")).toBe("true");
    expect(no.getAttribute("data-choice-letter")).toBe("B");
    expect(screen.getByRole("radio", { name: /Yes/ }).getAttribute("aria-checked")).toBe("false");
  });

  it("uses checkboxes when several answers are allowed", () => {
    render(
      <ChoiceCards
        labelledBy="x"
        options={[{ value: "stone", label: "Stone" }]}
        selected={[]}
        onToggle={() => {}}
        multiple
      />,
    );
    expect(screen.getByRole("checkbox", { name: /Stone/ })).toBeTruthy();
    expect(screen.getByText(/Choose as many as you like/)).toBeTruthy();
  });
});
