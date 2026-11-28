"use client";
import { useEffect, useId, useRef, useState } from "react";
import { searchParties } from "../lib/party-search";
import "./party-search.css";
type Party = {
  id: string;
  name: string;
  phone?: string;
  place?: string;
  tax_no?: string;
};
export default function ReportPartySelect({
  parties,
  value,
  onChange,
}: {
  parties: Party[];
  value: string;
  onChange: (id: string) => void;
}) {
  const id = useId(),
    list = useRef<HTMLDivElement>(null),
    selectedName = parties.find((party) => party.id === value)?.name || "";
  const [query, setQuery] = useState(selectedName),
    [open, setOpen] = useState(false),
    [active, setActive] = useState(-1);
  const matches = searchParties(parties, query),
    visible = matches.slice(0, 50),
    count = visible.length + 1,
    activeIndex = active < count ? active : -1;
  useEffect(() => {
    setQuery(selectedName);
  }, [value, selectedName]);
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const box = list.current,
      option = box?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!box || !option) return;
    const top = box.getBoundingClientRect().top + box.clientTop,
      bottom = top + box.clientHeight,
      row = option.getBoundingClientRect();
    if (row.top < top) box.scrollTop += row.top - top;
    else if (row.bottom > bottom) box.scrollTop += row.bottom - bottom;
  }, [open, activeIndex, query]);
  function choose(index: number) {
    const party = index === 0 ? null : visible[index - 1];
    if (index !== 0 && !party) return;
    onChange(party?.id || "");
    setQuery(party?.name || "");
    setOpen(false);
    setActive(-1);
  }
  return (
    <div
      className="report-party-select"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
          setQuery(selectedName);
          setActive(-1);
        }
      }}
    >
      <label htmlFor={id}>Party / Client</label>
      <input
        id={id}
        type="search"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${id}-options`}
        aria-describedby={`${id}-selection`}
        aria-activedescendant={
          open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined
        }
        placeholder="Search name, phone, PAN or address"
        value={query}
        onFocus={(event) => {
          event.currentTarget.select();
          setOpen(true);
          setActive(value ? 1 : 0);
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setActive(event.target.value.trim() ? 1 : 0);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent?.isComposing) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            setActive((index) =>
              !open || index < 0 || index >= count
                ? event.key === "ArrowDown"
                  ? 0
                  : count - 1
                : (index + (event.key === "ArrowDown" ? 1 : -1) + count) %
                  count,
            );
          } else if (event.key === "Enter" && open) {
            event.preventDefault();
            if (activeIndex >= 0) choose(activeIndex);
          } else if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
            setQuery(selectedName);
            setActive(-1);
          }
        }}
      />
      <small id={`${id}-selection`}>
        Selected: {selectedName || (value ? "Selected party" : "All parties")}
      </small>
      {value && (
        <button
          className="report-party-clear"
          type="button"
          onClick={() => choose(0)}
        >
          Clear party · show all
        </button>
      )}
      {open && (
        <div
          className="report-party-options"
          id={`${id}-options`}
          role="listbox"
          aria-label="Report parties"
          ref={list}
        >
          <button
            type="button"
            tabIndex={-1}
            id={`${id}-option-0`}
            role="option"
            aria-selected={activeIndex === 0}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => choose(0)}
          >
            All parties
          </button>
          {visible.map((party, index) => (
            <button
              key={party.id}
              type="button"
              tabIndex={-1}
              id={`${id}-option-${index + 1}`}
              role="option"
              aria-selected={activeIndex === index + 1}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(index + 1)}
            >
              <strong>{party.name}</strong>
              <small>
                {[
                  party.place,
                  party.phone,
                  party.tax_no ? `PAN ${party.tax_no}` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </button>
          ))}
          {!matches.length && (
            <p role="status">
              No matching party. Try another name, phone or PAN.
            </p>
          )}
          {matches.length > 50 && (
            <p role="status">
              Showing 50 of {matches.length} matches. Type more letters to
              narrow the list.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
