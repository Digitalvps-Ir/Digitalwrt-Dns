use serde_json::{json, Value};

const MINUTE: usize = 60;
const HOUR: usize = 3_600;
const DAY: usize = 86_400;
const CHART_SECONDS: usize = 48;

/// Reads the existing ingress counter. DNS workers never acquire this lock.
pub struct RequestWindows {
    samples: Box<[u32]>,
    elapsed: usize,
    total: u64,
    minute: u64,
    hour: u64,
    day: u64,
}

impl RequestWindows {
    pub fn new() -> Self {
        Self {
            samples: vec![0; DAY].into_boxed_slice(),
            elapsed: 0,
            total: 0,
            minute: 0,
            hour: 0,
            day: 0,
        }
    }

    pub fn sample(&mut self, second: usize, total: u64) {
        if second <= self.elapsed {
            return;
        }
        let count = total.saturating_sub(self.total).min(u64::from(u32::MAX)) as u32;
        self.total = total;
        if second - self.elapsed >= DAY {
            self.samples.fill(0);
            self.minute = 0;
            self.hour = 0;
            self.day = 0;
            self.elapsed = second - 1;
        }
        for tick in self.elapsed + 1..second {
            self.advance(tick, 0);
        }
        self.advance(second, count);
        self.elapsed = second;
    }

    fn advance(&mut self, tick: usize, count: u32) {
        let count64 = u64::from(count);
        let outgoing = |window: usize| {
            tick.checked_sub(window)
                .map_or(0, |previous| u64::from(self.samples[previous % DAY]))
        };
        self.minute = self.minute - outgoing(MINUTE) + count64;
        self.hour = self.hour - outgoing(HOUR) + count64;
        self.day = self.day - outgoing(DAY) + count64;
        self.samples[tick % DAY] = count;
    }

    pub fn json(&self) -> Value {
        let first = self.elapsed.saturating_sub(CHART_SECONDS - 1).max(1);
        let recent = (first..=self.elapsed)
            .map(|tick| self.samples[tick % DAY])
            .collect::<Vec<_>>();
        json!({
            "sampled_seconds": self.elapsed,
            "last_second": recent.last(),
            "last_minute": self.minute,
            "last_hour": self.hour,
            "last_day": self.day,
            "recent_seconds": recent,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{RequestWindows, DAY, HOUR, MINUTE};

    #[test]
    fn keeps_bursts_and_expires_each_window_independently() {
        let mut windows = RequestWindows::new();
        assert_eq!(windows.json()["last_second"], serde_json::Value::Null);
        windows.sample(1, 4);
        windows.sample(2, 4);
        windows.sample(3, 10);
        let counts = windows.json();
        assert_eq!(counts["last_second"], 6);
        assert_eq!(counts["last_minute"], 10);
        assert_eq!(counts["recent_seconds"], serde_json::json!([4, 0, 6]));

        windows.sample(MINUTE + 1, 10);
        let counts = windows.json();
        assert_eq!(counts["last_second"], 0);
        assert_eq!(counts["last_minute"], 6);
        assert_eq!(counts["last_hour"], 10);

        windows.sample(HOUR + 3, 10);
        assert_eq!(windows.json()["last_hour"], 0);
        assert_eq!(windows.json()["last_day"], 10);
        windows.sample(DAY + 1, 10);
        assert_eq!(windows.json()["last_day"], 6);
        windows.sample(DAY + 3, 10);
        assert_eq!(windows.json()["last_day"], 0);
        windows.sample(3 * DAY, 12);
        assert_eq!(windows.json()["last_day"], 2);
    }
}
