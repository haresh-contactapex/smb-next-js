"use client";

import { useState } from "react";
import Icon from "@/components/admin-panel/Icon";
import MediaSelectModal from "@/components/media/MediaSelectModal";
import { isMissingUpload } from "./helpers";
import { productImageAlt } from "@/lib/shared/imageAlt";

const ACCEPT = "image/jpeg,image/png,image/webp,video/*,.glb,.usdz";

export default function MediaSection({ title = "", metal = "", media, mediaError, sectionRef, onAddFiles, onAddLibraryItems, onRemoveMedia, onReorderMedia }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  // Tile being dragged to a new position, and the tile it is currently hovering over.
  const [dragIndex, setDragIndex] = useState(null);
  const [overIndex, setOverIndex] = useState(null);

  function endReorder() {
    setDragIndex(null);
    setOverIndex(null);
  }

  function closePicker() {
    setPickerOpen(false);
  }

  function handleFilesPicked(fileList) {
    if (fileList && fileList.length) onAddFiles(fileList);
  }

  function handleDragEnter(e) {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(true);
  }
  function handleDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
  }
  function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    if (e.dataTransfer.files.length) handleFilesPicked(e.dataTransfer.files);
  }

  return (
    <section ref={sectionRef} className="bg-white dark:bg-darksurface border border-slate-200 dark:border-white/5 rounded-2xl shadow-card p-5">
      <h2 className="text-sm font-bold text-slate-800 dark:text-white mb-3">Media</h2>

      <div
        tabIndex={0}
        role="button"
        aria-label="Add media: choose from the Media library or upload from your computer"
        aria-haspopup="dialog"
        onClick={() => setPickerOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setPickerOpen(true);
          }
        }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`media-dropzone${dragOver ? " drag-over" : ""} border-2 border-dashed rounded-2xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors hover:border-primary-400 dark:hover:border-accent-500/50${
          mediaError
            ? " border-red-400 bg-red-50 dark:bg-red-500/10"
            : " border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-darksurface2/40"
        }`}
      >
        <Icon name="upload-cloud" className="w-10 h-10 text-slate-400 mb-2" />
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
          Drag and drop images, videos, or 3D models
        </p>
        <p className="text-xs text-slate-400 mt-1">
          or <span className="text-primary-600 dark:text-accent-400 font-semibold underline">choose from the Media library</span>{" "}
          / browse files — images (.jpg, .jpeg, .png, .webp, up to 5MB), video, .glb, .usdz
        </p>
      </div>

      <MediaSelectModal
        open={pickerOpen}
        onClose={closePicker}
        onSelectItems={onAddLibraryItems}
        onUploadFiles={handleFilesPicked}
        selectedUrls={media.map((m) => m.url)}
        title="Add product media"
        confirmLabel="Add to product"
        accept={ACCEPT}
        uploadHint="Images (.jpg, .jpeg, .png, .webp, up to 5MB), video, .glb, .usdz"
      />

      {media.length > 1 && (
        <p className="text-xs text-slate-400 mt-3">
          Drag images to reorder them. The first one is the main image, and the storefront shows them in this order.
        </p>
      )}
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 mt-4">
        {media.map((m, i) => (
          <div
            key={`${m.name}-${i}`}
            draggable={media.length > 1}
            onDragStart={(e) => {
              setDragIndex(i);
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", String(i));
            }}
            onDragOver={(e) => {
              if (dragIndex === null) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (overIndex !== i) setOverIndex(i);
            }}
            onDrop={(e) => {
              if (dragIndex === null) return;
              e.preventDefault();
              onReorderMedia(dragIndex, i);
              endReorder();
            }}
            onDragEnd={endReorder}
            className={`relative group border rounded-xl overflow-hidden aspect-square bg-slate-100 dark:bg-darksurface2/60 flex items-center justify-center${
              media.length > 1 ? " cursor-grab active:cursor-grabbing" : ""
            }${dragIndex === i ? " opacity-40" : ""}${
              overIndex === i && dragIndex !== null && dragIndex !== i
                ? " border-primary-500 ring-2 ring-primary-400"
                : " border-slate-200 dark:border-white/10"
            }`}
          >
            {isMissingUpload(m) ? (
              <div className="flex flex-col items-center justify-center gap-1 p-2 text-center">
                <Icon name="upload-cloud" className="w-6 h-6 text-error" />
                <span className="text-[11px] font-semibold text-error">Missing</span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 break-all line-clamp-2">
                  {m.name || "file"} — remove and upload again
                </span>
              </div>
            ) : m.type === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element -- blob: previews and uploaded /uploads URLs, not optimizable by next/image
              <img
                src={m.url}
                alt={title.trim() ? productImageAlt({ title, metal, index: i }) : m.name || ""}
                draggable={false}
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.opacity = 0.15;
                }}
              />
            ) : m.type === "video" ? (
              <>
                <video src={m.url} draggable={false} className="w-full h-full object-cover" muted />
                <span className="absolute bottom-1.5 left-1.5 w-6 h-6 rounded-full bg-slate-900/70 text-white flex items-center justify-center">
                  <Icon name="film" className="w-3.5 h-3.5" />
                </span>
              </>
            ) : (
              <>
                <Icon name="package" className="w-8 h-8 text-slate-400" />
                <span className="absolute bottom-1 left-1 right-1 text-[10px] text-slate-500 dark:text-slate-400 truncate text-center">
                  {m.name || "3D model"}
                </span>
              </>
            )}
            <button
              type="button"
              aria-label={`Remove ${m.name || "media"}`}
              onClick={() => onRemoveMedia(i)}
              className={`absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-900/70 text-white text-xs group-hover:opacity-100 focus:opacity-100 transition flex items-center justify-center${
                isMissingUpload(m) ? " opacity-100" : " opacity-0"
              }`}
            >
              &times;
            </button>
            {i === 0 && media.length > 1 && (
              <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md bg-slate-900/70 text-white text-[10px] font-semibold">
                Main
              </span>
            )}
            {media.length > 1 && (
              <div className="absolute bottom-1 right-1 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition">
                <button
                  type="button"
                  aria-label={`Move ${m.name || "media"} earlier`}
                  disabled={i === 0}
                  onClick={() => onReorderMedia(i, i - 1)}
                  className="w-6 h-6 rounded-full bg-slate-900/70 text-white text-xs disabled:opacity-30 flex items-center justify-center"
                >
                  &larr;
                </button>
                <button
                  type="button"
                  aria-label={`Move ${m.name || "media"} later`}
                  disabled={i === media.length - 1}
                  onClick={() => onReorderMedia(i, i + 1)}
                  className="w-6 h-6 rounded-full bg-slate-900/70 text-white text-xs disabled:opacity-30 flex items-center justify-center"
                >
                  &rarr;
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {media.length === 0 && (
        <p className={`text-xs mt-3${mediaError ? " text-error" : " text-slate-400"}`}>
          {mediaError
            ? "Add at least one image, video, or 3D model before saving."
            : "No media yet. Uploaded images, videos, and 3D models will appear here in a grid."}
        </p>
      )}
    </section>
  );
}
