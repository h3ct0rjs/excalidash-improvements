import type { DrawingMarks } from "../types";
import { api } from "./client";

// Fork: per-user stars and recently opened drawings.

export const getDrawingMarks = async (): Promise<DrawingMarks> => {
  const response = await api.get<DrawingMarks>("/drawing-marks");
  return response.data;
};

export const setDrawingFavorite = async (id: string, favorite: boolean) => {
  await api.put(`/drawing-marks/${id}/favorite`, { favorite });
};

export const markDrawingOpened = async (id: string) => {
  await api.post(`/drawing-marks/${id}/opened`);
};
