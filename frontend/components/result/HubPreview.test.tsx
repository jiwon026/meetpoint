import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, test, vi } from "vitest";
import type { Place } from "@/lib/api/types";
import { track } from "@/lib/analytics";
import { API } from "@/lib/test/fixtures";
import { renderWithClient } from "@/lib/test/render";
import { server } from "@/lib/test/server";
import { HubPreview } from "./HubPreview";

function place(id: string, name: string, category: string): Place {
  return { id, name, category, address: "", distance_m: 226, url: `https://place.map.kakao.com/${id}`, lat: 37.5, lng: 127 };
}

function serve(byKind: Record<string, Place[] | "fail">) {
  server.use(
    http.get(`${API}/rooms/abc123/hubs/1/content`, ({ request }) => {
      const kind = new URL(request.url).searchParams.get("kind") ?? "";
      const items = byKind[kind] ?? [];
      if (items === "fail") return HttpResponse.json({ detail: "x" }, { status: 429 });
      return HttpResponse.json({ kind, items, error: null });
    }),
  );
}

const show = () => renderWithClient(<HubPreview slug="abc123" hubId={1} rank={2} />);

test("맛집, 카페, 술집을 첫 번째 가게 한 곳씩 보여주고, 누르면 카카오맵으로 가며 종류와 순위를 남긴다", async () => {
  serve({
    food: [place("1", "우정", "떡볶이"), place("9", "백송", "갈비")],
    cafe: [place("2", "이오프", "카페")],
    drink: [place("3", "유메오뎅", "오뎅바")],
  });
  show();
  const links = await screen.findAllByRole("link");
  expect(links.map((link) => link.textContent)).toEqual([
    "우정떡볶이도보 약 4분",
    "이오프카페도보 약 4분",
    "유메오뎅오뎅바도보 약 4분",
  ]);
  expect(links[1]).toHaveAttribute("href", "https://place.map.kakao.com/2");
  vi.mocked(track).mockClear();
  await userEvent.click(links[1]);
  expect(track).toHaveBeenCalledExactlyOnceWith("hub_preview_clicked", { kind: "cafe", rank: 2 });
});

test("맛집과 술집 목록의 첫 가게가 같으면 술집은 다음 가게를 보여준다", async () => {
  serve({
    food: [place("3", "유메오뎅", "오뎅바")],
    drink: [place("3", "유메오뎅", "오뎅바"), place("4", "플롯", "칵테일바")],
  });
  show();
  const links = await screen.findAllByRole("link");
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "https://place.map.kakao.com/3",
    "https://place.map.kakao.com/4",
  ]);
});

test("못 불러온 종류는 빼고 나머지만 보여준다", async () => {
  serve({ food: "fail", cafe: [place("2", "이오프", "카페")] });
  show();
  expect(await screen.findAllByRole("link")).toHaveLength(1);
});

test("보여줄 가게가 하나도 없으면 칸을 없앤다", async () => {
  serve({ food: "fail" });
  show();
  expect(screen.getByTestId("hub-preview")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByTestId("hub-preview")).toBeNull());
});
