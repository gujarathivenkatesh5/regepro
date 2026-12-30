import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaUploader } from "@/components/media/MediaUploader";

const uploadMock = vi.fn();
const registerUrlMock = vi.fn();

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: { _tag?: string }) => {
    if (fn?._tag === "registerExternalMediaUrl") return registerUrlMock;
    return uploadMock;
  },
}));

vi.mock("@/lib/media.functions", () => ({
  uploadMediaAsset: { _tag: "uploadMediaAsset" },
  registerExternalMediaUrl: { _tag: "registerExternalMediaUrl" },
}));

vi.mock("@/components/media/LogoAdjustDialog", () => ({
  LogoAdjustDialog: () => null,
}));

describe("MediaUploader image URL & storage reduction", () => {
  afterEach(cleanup);

  beforeEach(() => {
    uploadMock.mockReset();
    registerUrlMock.mockReset();
  });

  it("applies valid https:// URLs with 0 B uploaded when persistUrl is false", () => {
    const onUploaded = vi.fn();
    render(
      <MediaUploader
        businessId="BIZ1"
        category="product"
        label="Dish photo"
        onUploaded={onUploaded}
      />,
    );

    const input = screen.getByLabelText("Dish photo URL");
    fireEvent.change(input, { target: { value: "https://cdn.example.com/dishes/biryani.webp" } });
    fireEvent.click(screen.getByRole("button", { name: "Use URL" }));

    expect(onUploaded).toHaveBeenCalledWith({
      id: "external-url",
      url: "https://cdn.example.com/dishes/biryani.webp",
      thumbUrl: "https://cdn.example.com/dishes/biryani.webp",
      original_filename: "biryani.webp",
      file_size: 0,
      width: null,
      height: null,
    });
    expect(uploadMock).not.toHaveBeenCalled();
    expect(registerUrlMock).not.toHaveBeenCalled();
  });

  it("blocks invalid or private URLs and skips onUploaded", () => {
    const onUploaded = vi.fn();
    render(
      <MediaUploader
        businessId="BIZ1"
        category="gallery"
        label="Room photo"
        onUploaded={onUploaded}
      />,
    );

    const input = screen.getByLabelText("Room photo URL");
    fireEvent.change(input, { target: { value: "http://127.0.0.1/secret.png" } });
    fireEvent.click(screen.getByRole("button", { name: "Use URL" }));

    expect(onUploaded).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/https/i);
  });

  it("registers a 0-byte media record when persistUrl is true", async () => {
    const onUploaded = vi.fn();
    registerUrlMock.mockResolvedValueOnce({
      id: "550e8400-e29b-41d4-a716-446655440000",
      url: "https://cdn.example.com/gallery/hotel.jpg",
      thumbUrl: "https://cdn.example.com/gallery/hotel.jpg",
      original_filename: "hotel.jpg",
      file_size: 0,
      width: null,
      height: null,
    });

    render(
      <MediaUploader
        businessId="BIZ1"
        category="gallery"
        label="Add gallery photo"
        persistUrl
        onUploaded={onUploaded}
      />,
    );

    fireEvent.change(screen.getByLabelText("Add gallery photo URL"), {
      target: { value: "https://cdn.example.com/gallery/hotel.jpg" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Use URL" }));

    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(registerUrlMock).toHaveBeenCalledWith({
      data: {
        businessId: "BIZ1",
        url: "https://cdn.example.com/gallery/hotel.jpg",
        category: "gallery",
        altText: "hotel",
      },
    });
    expect(onUploaded.mock.calls[0]![0].id).toBe("550e8400-e29b-41d4-a716-446655440000");
  });

  it("hides external URL input for private document uploads", () => {
    render(
      <MediaUploader
        businessId="BIZ1"
        category="document"
        accessType="private"
        label="Attach contract"
        onUploaded={() => {}}
      />,
    );

    expect(screen.queryByLabelText("Attach contract URL")).toBeNull();
  });
});
