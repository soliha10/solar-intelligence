import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { inspectionsApi } from "@/services/api";
import type { InspectionDetail } from "@/types/api";
import { ImageUploader } from "./ImageUploader";
import { renderWithProviders } from "./test-utils";

vi.mock("@/services/api", () => ({ inspectionsApi: { uploadImage: vi.fn() } }));

const inspection = {
  id: 5,
  status: "IN_PROGRESS",
  inspection_type: "THERMAL",
  total_images: 0,
} as InspectionDetail;

const input = () => screen.getByTestId("image-file-input") as HTMLInputElement;

describe("ImageUploader", () => {
  beforeEach(() => vi.mocked(inspectionsApi.uploadImage).mockReset());

  it("rejects unsupported and oversized files with a message", async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderWithProviders(<ImageUploader inspection={inspection} />);
    const txt = new File(["hello"], "notes.txt", { type: "text/plain" });
    const big = new File(["x"], "huge.jpg", { type: "image/jpeg" });
    Object.defineProperty(big, "size", { value: 26 * 1024 * 1024 });
    await user.upload(input(), [txt, big]);

    expect(screen.getByText("Unsupported file type. Allowed: JPEG, PNG, TIFF")).toBeInTheDocument();
    expect(screen.getByText("File exceeds the 25 MB limit")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Upload \d/ })).not.toBeInTheDocument();
  });

  it("previews an accepted file and uploads it with the inspection's image type", async () => {
    vi.mocked(inspectionsApi.uploadImage).mockImplementation(async (_id, _file, _type, onProgress) => {
      onProgress?.(100);
      return { id: 1 } as never;
    });
    const user = userEvent.setup();
    renderWithProviders(<ImageUploader inspection={inspection} />);
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "frame_001.jpg", { type: "image/jpeg" });
    await user.upload(input(), file);

    expect(screen.getByAltText("Preview of frame_001.jpg")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Upload 1 Thermal image" }));
    await waitFor(() => expect(inspectionsApi.uploadImage).toHaveBeenCalledWith(5, file, "THERMAL", expect.any(Function)));
    expect(await screen.findByText("Uploaded")).toBeInTheDocument();
  });

  it("is locked once the inspection is completed", () => {
    renderWithProviders(<ImageUploader inspection={{ ...inspection, status: "COMPLETED" }} />);
    expect(screen.getByText(/This inspection is completed/)).toBeInTheDocument();
    expect(screen.queryByTestId("image-file-input")).not.toBeInTheDocument();
  });
});
