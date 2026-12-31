import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, expect, test, vi } from "vitest";
import { API, participant, result, room } from "@/lib/test/fixtures";
import { clientWrapper } from "@/lib/test/render";
import { server } from "@/lib/test/server";
import { ApiError } from "./client";
import {
  resultPath,
  shouldRetry,
  useAddParticipant,
  useHubContent,
  usePlaceSearch,
  useResult,
  useRoom,
  useSetParticipantActive,
  useStationSearch,
} from "./hooks";

afterEach(() => vi.useRealTimers());

test("resultPath는 필터를 쿼리로 붙인다", () => {
  expect(resultPath("abc123", { regions: null, themes: null })).toBe("/rooms/abc123/result");
  expect(resultPath("abc123", { regions: ["서울"], themes: ["cafe", "play"] })).toBe(
    "/rooms/abc123/result?region=%EC%84%9C%EC%9A%B8&theme=cafe&theme=play",
  );
});

test("shouldRetry는 4xx를 다시 시도하지 않는다", () => {
  expect(shouldRetry(0, new ApiError(404, "x"))).toBe(false);
  expect(shouldRetry(0, new ApiError(500, "x"))).toBe(true);
  expect(shouldRetry(2, new ApiError(500, "x"))).toBe(false);
});

test("useRoom은 방을 불러온다", async () => {
  server.use(http.get(`${API}/rooms/abc123`, () => HttpResponse.json(room({ title: "주말" }))));
  const { result: hook } = renderHook(() => useRoom("abc123"), { wrapper: clientWrapper() });
  await waitFor(() => expect(hook.current.data?.title).toBe("주말"));
});

// 없는 방을 계속 부르면 서버가 그 IP를 막아 다른 방까지 못 쓴다. 서버 오류는 곧 나을 수 있어 계속 부른다.
test.each([
  [404, 1],
  [410, 1],
  [500, 4],
])("방과 추천은 %i를 받은 뒤 30초 동안 모두 %i번 부른다", async (status, expected) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const calls = { room: 0, result: 0 };
  const fail = () => HttpResponse.json({ detail: "x" }, { status });
  server.use(
    http.get(`${API}/rooms/gone22`, () => (calls.room++, fail())),
    http.get(`${API}/rooms/gone22/result`, () => (calls.result++, fail())),
  );
  const { result: hook } = renderHook(
    () => [useRoom("gone22"), useResult("gone22", { regions: null, themes: null })],
    { wrapper: clientWrapper() },
  );
  await waitFor(() => expect(hook.current.every((query) => query.isError)).toBe(true));
  for (let i = 0; i < 3; i++) await act(() => vi.advanceTimersByTimeAsync(10_100));
  expect(calls).toEqual({ room: expected, result: expected });
});

test("useHubContent는 오류가 담긴 응답이면 다시 열 때 새로 부르고, 제대로 받으면 다시 부르지 않는다", async () => {
  let calls = 0;
  server.use(
    http.get(`${API}/rooms/abc123/hubs/1/content`, () => {
      calls++;
      return HttpResponse.json({ kind: "food", items: [], error: calls === 1 ? "지금 불러올 수 없어요" : null });
    }),
  );
  const wrapper = clientWrapper();
  const open = () => renderHook(() => useHubContent("abc123", 1, "food", "recommended"), { wrapper });
  const first = open();
  await waitFor(() => expect(first.result.current.data?.error).toBe("지금 불러올 수 없어요"));
  first.unmount();
  const second = open();
  await waitFor(() => expect(second.result.current.data?.error).toBeNull());
  second.unmount();
  const third = open();
  expect(third.result.current.fetchStatus).toBe("idle");
  expect(calls).toBe(2);
});

test("useResult는 필터를 쿼리로 보낸다", async () => {
  let seen = "";
  server.use(
    http.get(`${API}/rooms/abc123/result`, ({ request }) => {
      seen = new URL(request.url).search;
      return HttpResponse.json(result({ regions: ["경기"] }));
    }),
  );
  const { result: hook } = renderHook(() => useResult("abc123", { regions: ["경기"], themes: "any" }), {
    wrapper: clientWrapper(),
  });
  await waitFor(() => expect(hook.current.data?.regions).toEqual(["경기"]));
  expect(new URLSearchParams(seen).getAll("region")).toEqual(["경기"]);
  expect(new URLSearchParams(seen).get("theme")).toBe("any");
});

test("useAddParticipant는 본문을 보내고 결과를 돌려준다", async () => {
  let body: unknown = null;
  server.use(
    http.post(`${API}/rooms/abc123/participants`, async ({ request }) => {
      body = await request.json();
      return HttpResponse.json(participant({ id: 7 }), { status: 201 });
    }),
  );
  const { result: hook } = renderHook(() => useAddParticipant("abc123"), { wrapper: clientWrapper() });
  hook.current.mutate({ nickname: "민수", station_id: 2 });
  await waitFor(() => expect(hook.current.data?.id).toBe(7));
  expect(body).toEqual({ nickname: "민수", station_id: 2 });
});

test("useSetParticipantActive는 PATCH로 active를 보낸다", async () => {
  let body: unknown = null;
  server.use(
    http.patch(`${API}/rooms/abc123/participants/7`, async ({ request }) => {
      body = await request.json();
      return HttpResponse.json(participant({ id: 7, active: false }));
    }),
  );
  const { result: hook } = renderHook(() => useSetParticipantActive("abc123"), { wrapper: clientWrapper() });
  hook.current.mutate({ id: 7, active: false });
  await waitFor(() => expect(hook.current.data?.active).toBe(false));
  expect(body).toEqual({ active: false });
});

test("useStationSearch는 빈 검색어로는 부르지 않는다", async () => {
  const { result: hook } = renderHook(() => useStationSearch("  "), { wrapper: clientWrapper() });
  expect(hook.current.fetchStatus).toBe("idle");
});

test("usePlaceSearch는 검색어를 URL이 아니라 본문으로 보낸다", async () => {
  let url = "";
  let body: unknown = null;
  server.use(
    http.post(`${API}/places/search`, async ({ request }) => {
      url = request.url;
      body = await request.json();
      return HttpResponse.json({ items: [{ name: "강남구청", address: "서울 강남구 삼성동 16-1" }], error: null });
    }),
  );
  const { result: hook } = renderHook(() => usePlaceSearch("강남구청"), { wrapper: clientWrapper() });
  await waitFor(() => expect(hook.current.data?.items).toHaveLength(1));
  expect(url).toBe(`${API}/places/search`);
  expect(body).toEqual({ q: "강남구청" });
});
